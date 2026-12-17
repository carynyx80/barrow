// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {SquawkRegistry} from "../core/SquawkRegistry.sol";
import {SquawkOracle} from "./SquawkOracle.sol";
import {SequencerHeartbeat} from "./SequencerHeartbeat.sol";
import {VammMath} from "./VammMath.sol";
import {FullMath} from "../lib/FullMath.sol";
import {SafeTransfer} from "../lib/SafeTransfer.sol";
import {
    ISquawkVault,
    ISquawkFeeRouter,
    ISquawkCallsView,
    ISquawkCallsHooks,
    ISquawkAccountFactory
} from "../interfaces/ISquawk.sol";

/// @title SquawkPerps — oracle-anchored vAMM perps with isolated margin (spec §7.2).
/// @notice Entry = vAMM fill; equity / liquidation at index; profit cap reserved in the vault at open;
/// liquidation at index (no fill); `minHoldSec` latency clamp; continuous premium funding.
/// Collateral in this version: USDG only (cbBTC/USDC collateral is not yet built — see README).
/// Margin withdrawals (close / reduce payouts) credit only the position's own account (A3).
contract SquawkPerps is Governed {
    using FullMath for uint256;
    using SafeTransfer for address;

    uint256 internal constant WAD = 1e18;
    uint256 internal constant BPS = 10_000;
    uint256 internal constant USDG_TO_USD = 1e12; // USDG has 6 decimals

    struct Position {
        address account;
        bytes32 market;
        bool isLong;
        uint64 openedAt;
        uint256 size; // base × 1e18
        uint256 entry; // fill price USD × 1e18
        uint256 marginUsdg;
        uint256 reservedUsdg; // profit cap reservation
        int256 fEntry;
        bytes32 callId; // call this position copied/faded (0 if none)
    }

    struct MarketState {
        int256 skew; // OI_long − OI_short (base × 1e18)
        uint256 oiLongUsd; // Σ entry notional
        uint256 oiShortUsd;
        int256 cumFunding; // F_m (×1e18 fraction)
        uint64 lastFunding;
    }

    struct OpenParams {
        bytes32 market;
        bool isLong;
        uint256 marginUsdg; // deposited from the account (6 dec)
        uint256 sizeUsd; // notional at index, USD × 1e18
        uint256 limitPrice; // long: max fill; short: min fill (0 = none)
        bytes32 callId; // copy/fade reference (0 if none)
        bool isFade;
    }

    struct CloseResult {
        int256 pnlUsd;
        int256 fundingUsd;
        uint256 feeUsdg;
        uint256 payoutUsdg;
        uint256 fill;
    }

    SquawkRegistry public immutable registry;
    SquawkOracle public immutable oracle;
    SequencerHeartbeat public immutable heartbeat;
    ISquawkVault public immutable vault;
    address public immutable usdg;
    ISquawkAccountFactory public immutable factory;
    ISquawkFeeRouter public feeRouter;
    address public calls;

    uint16 public profitCapMultiple = 9;
    uint16 public liqFeeBps = 50;
    uint32 public minHoldSec = 60;
    uint16 public copyFeeBps = 10;
    uint16 public usdgDepegBps = 50;
    uint256 public fundingK = 1e18 / uint256(8 hours); // premium p ⇒ p per 8 h
    uint256 public maxFundingRate = 1e15 / uint256(3600); // 0.1 %/h per second

    uint256 public nextPositionId = 1;
    mapping(uint256 => Position) internal _positions;
    mapping(bytes32 => MarketState) public marketState;

    event PositionOpened(
        uint256 indexed id,
        address indexed account,
        bytes32 indexed market,
        bool isLong,
        uint256 size,
        uint256 fill,
        uint256 indexPrice,
        uint256 marginUsdg,
        uint256 feeUsdg,
        bytes32 callId
    );
    event PositionDecreased(
        uint256 indexed id,
        address indexed account,
        uint256 sizeClosed,
        uint256 fill,
        uint256 indexPrice,
        int256 pnlUsd,
        int256 fundingUsd,
        uint256 feeUsdg,
        uint256 payoutUsdg,
        bool closed
    );
    event MarginAdded(uint256 indexed id, uint256 amountUsdg);
    event Liquidated(
        uint256 indexed id, address indexed liquidator, uint256 indexPrice, int256 equityUsd, uint256 liqFeeUsdg
    );
    event BadDebt(bytes32 indexed market, uint256 amountUsd);
    event FundingUpdated(bytes32 indexed market, int256 ratePerSec, int256 cumFunding);
    event PerpsParams(uint16 profitCapMultiple, uint16 liqFeeBps, uint32 minHoldSec, uint16 copyFeeBps);

    error NotAccount();
    error NotPositionOwner();
    error MarketNotOpen();
    error MarketHalted();
    error SequencerGrace();
    error BoundsRejected(uint256 postMark, uint256 premiumBps);
    error Slippage(uint256 fill, uint256 limit);
    error Leverage();
    error OiCap();
    error MarginTooSmall();
    error NotCopied();
    error NotLiquidatable();
    error BadSize();
    error UsdgDepeg();

    constructor(
        address governor_,
        address guardian_,
        SquawkRegistry registry_,
        SquawkOracle oracle_,
        SequencerHeartbeat heartbeat_,
        ISquawkVault vault_,
        address usdg_,
        ISquawkAccountFactory factory_
    ) Governed(governor_, guardian_) {
        registry = registry_;
        oracle = oracle_;
        heartbeat = heartbeat_;
        vault = vault_;
        usdg = usdg_;
        factory = factory_;
    }

    // ------------------------------------------------------------------ admin
    function setWiring(ISquawkFeeRouter feeRouter_, address calls_) external onlyGovernor {
        feeRouter = feeRouter_;
        calls = calls_;
    }

    function setParams(uint16 capMultiple, uint16 liqFee, uint32 minHold, uint16 copyFee) external onlyGovernor {
        _bound(capMultiple, 1, 20);
        _bound(liqFee, 0, 200);
        _bound(minHold, 0, 600);
        _bound(copyFee, 0, 25);
        profitCapMultiple = capMultiple;
        liqFeeBps = liqFee;
        minHoldSec = minHold;
        copyFeeBps = copyFee;
        emit PerpsParams(capMultiple, liqFee, minHold, copyFee);
    }

    function setFunding(uint256 k, uint256 maxRate) external onlyGovernor {
        _bound(k, 0, 1e18 / uint256(3600));
        _bound(maxRate, 0, 1e16 / uint256(3600)); // ≤ 1 %/h
        fundingK = k;
        maxFundingRate = maxRate;
    }

    // ------------------------------------------------------------------ views
    function position(uint256 id) external view returns (Position memory) {
        return _positions[id];
    }

    function positionOwner(uint256 id) external view returns (address) {
        return _positions[id].account;
    }

    function currentFunding(bytes32 id, uint256 p) public view returns (int256 cum) {
        MarketState storage ms = marketState[id];
        cum = ms.cumFunding;
        if (ms.lastFunding != 0 && block.timestamp > ms.lastFunding) {
            SquawkRegistry.Market memory m = registry.market(id);
            int256 rate = VammMath.fundingRate(p, m.params.depthUsd, ms.skew, fundingK, maxFundingRate);
            cum += rate * int256(block.timestamp - ms.lastFunding);
        }
    }

    /// @notice Unrealised PnL (capped) minus funding owed at the current index, USD × 1e18.
    function unrealisedPnl(uint256 id) public view returns (int256) {
        Position memory pos = _positions[id];
        if (pos.size == 0) return 0;
        SquawkRegistry.Market memory m = registry.market(pos.market);
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeCloseSec);
        int256 pnl = VammMath.pnlAtIndex(pos.isLong, pos.size, pos.entry, p);
        uint256 cap = pos.reservedUsdg * USDG_TO_USD;
        if (pnl > int256(cap)) pnl = int256(cap);
        return pnl - VammMath.fundingOwed(pos.isLong, pos.size, pos.entry, currentFunding(pos.market, p) - pos.fEntry);
    }

    function isLiquidatable(uint256 id) public view returns (bool) {
        Position memory pos = _positions[id];
        if (pos.size == 0) return false;
        SquawkRegistry.Market memory m = registry.market(pos.market);
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeCloseSec);
        int256 owed = VammMath.fundingOwed(pos.isLong, pos.size, pos.entry, currentFunding(pos.market, p) - pos.fEntry);
        return VammMath.isLiquidatable(
            pos.isLong, pos.size, pos.entry, pos.marginUsdg * USDG_TO_USD, pos.reservedUsdg * USDG_TO_USD, owed, p,
            m.params.mmrBps
        );
    }

    /// @notice Quote an open at the current index (no state change).
    function quoteOpen(bytes32 id, bool isLong, uint256 sizeUsd)
        external
        view
        returns (uint256 fill, uint256 postMark, uint256 premiumBps, bool accepted)
    {
        SquawkRegistry.Market memory m = registry.market(id);
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeOpenSec);
        uint256 size = sizeUsd.mulDiv(WAD, p);
        int256 delta = isLong ? int256(size) : -int256(size);
        int256 s = marketState[id].skew;
        (accepted, postMark, premiumBps) =
            VammMath.checkBounds(p, m.params.depthUsd, s, delta, m.params.maxSkewBps, m.params.maxPremiumBps);
        (, fill) = VammMath.quote(p, m.params.depthUsd, s, delta);
    }

    // ------------------------------------------------------------------ funding
    function pokeFunding(bytes32 id) external {
        SquawkRegistry.Market memory m = registry.market(id);
        if (m.state == SquawkRegistry.MarketState.NONE) revert MarketNotOpen();
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeCloseSec);
        _updateFunding(id, p, m.params.depthUsd);
    }

    function _updateFunding(bytes32 id, uint256 p, uint256 d) internal {
        MarketState storage ms = marketState[id];
        uint64 last = ms.lastFunding;
        if (last != 0 && block.timestamp > last) {
            int256 rate = VammMath.fundingRate(p, d, ms.skew, fundingK, maxFundingRate);
            ms.cumFunding += rate * int256(block.timestamp - last);
            emit FundingUpdated(id, rate, ms.cumFunding);
        }
        ms.lastFunding = uint64(block.timestamp);
    }

    // ------------------------------------------------------------------ open
    function open(OpenParams calldata o) external returns (uint256 id) {
        if (!factory.isAccount(msg.sender)) revert NotAccount();
        SquawkRegistry.Market memory m = registry.market(o.market);
        if (m.state != SquawkRegistry.MarketState.OPEN) revert MarketNotOpen();
        heartbeat.beat();
        if (!heartbeat.riskAllowed()) revert SequencerGrace();
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeOpenSec);
        if (m.stockToken != address(0)) oracle.requireStockLive(m.stockToken);
        _checkUsdgPeg();
        _updateFunding(o.market, p, m.params.depthUsd);

        uint256 size = o.sizeUsd.mulDiv(WAD, p);
        if (size == 0) revert BadSize();
        int256 delta = o.isLong ? int256(size) : -int256(size);
        MarketState storage ms = marketState[o.market];
        {
            (bool ok, uint256 pm, uint256 prem) = VammMath.checkBounds(
                p, m.params.depthUsd, ms.skew, delta, m.params.maxSkewBps, m.params.maxPremiumBps
            );
            if (!ok) revert BoundsRejected(pm, prem);
        }
        (uint256 q, uint256 fill) = VammMath.quote(p, m.params.depthUsd, ms.skew, delta);
        if (o.limitPrice != 0 && (o.isLong ? fill > o.limitPrice : fill < o.limitPrice)) {
            revert Slippage(fill, o.limitPrice);
        }

        // fees (rounded up, in USDG)
        uint256 openFeeUsdg = q.mulDivUp(m.params.openFeeBps, BPS).divUp(USDG_TO_USD);
        uint256 copyFeeUsdg;
        if (o.callId != bytes32(0)) {
            if (!ISquawkCallsView(calls).hasCopied(o.callId, msg.sender)) revert NotCopied();
            copyFeeUsdg = q.mulDivUp(copyFeeBps, BPS).divUp(USDG_TO_USD);
        }
        if (o.marginUsdg <= openFeeUsdg + copyFeeUsdg) revert MarginTooSmall();
        uint256 marginNet = o.marginUsdg - openFeeUsdg - copyFeeUsdg;
        if (q > marginNet * USDG_TO_USD * m.params.maxLeverage) revert Leverage();

        // OI cap per side
        uint256 capUsd = vault.totalAssets() * USDG_TO_USD * m.params.oiCapBps / BPS;
        if (o.isLong) {
            if (ms.oiLongUsd + q > capUsd) revert OiCap();
            ms.oiLongUsd += q;
        } else {
            if (ms.oiShortUsd + q > capUsd) revert OiCap();
            ms.oiShortUsd += q;
        }
        ms.skew += delta;

        uint256 reserved = marginNet * profitCapMultiple;
        vault.reserve(reserved);

        usdg.safeTransferFrom(msg.sender, address(this), o.marginUsdg);
        _payFee(0, openFeeUsdg, bytes32(0), false);
        _payFee(2, copyFeeUsdg, o.callId, o.isFade);

        id = nextPositionId++;
        _positions[id] = Position({
            account: msg.sender,
            market: o.market,
            isLong: o.isLong,
            openedAt: uint64(block.timestamp),
            size: size,
            entry: fill,
            marginUsdg: marginNet,
            reservedUsdg: reserved,
            fEntry: ms.cumFunding,
            callId: o.callId
        });
        emit PositionOpened(
            id, msg.sender, o.market, o.isLong, size, fill, p, marginNet, openFeeUsdg + copyFeeUsdg, o.callId
        );
    }

    function addMargin(uint256 id, uint256 amountUsdg) external {
        Position storage pos = _positions[id];
        if (pos.account != msg.sender) revert NotPositionOwner();
        usdg.safeTransferFrom(msg.sender, address(this), amountUsdg);
        pos.marginUsdg += amountUsdg;
        emit MarginAdded(id, amountUsdg);
    }

    // ------------------------------------------------------------------ reduce / close
    function close(uint256 id) external returns (CloseResult memory r) {
        r = _decrease(id, _positions[id].size);
    }

    function reduce(uint256 id, uint256 sizeDelta) external returns (CloseResult memory r) {
        r = _decrease(id, sizeDelta);
    }

    function _decrease(uint256 id, uint256 sz) internal returns (CloseResult memory r) {
        Position memory pos = _positions[id];
        if (pos.account != msg.sender) revert NotPositionOwner();
        if (sz == 0 || sz > pos.size) revert BadSize();
        SquawkRegistry.Market memory m = registry.market(pos.market);
        if (m.state == SquawkRegistry.MarketState.HALTED) revert MarketHalted();
        heartbeat.beat(); // closes are always allowed during grace
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeCloseSec);
        _updateFunding(pos.market, p, m.params.depthUsd);
        MarketState storage ms = marketState[pos.market];

        bool full = sz == pos.size;
        uint256 marginPart = full ? pos.marginUsdg : pos.marginUsdg.mulDiv(sz, pos.size);
        uint256 reservedPart = full ? pos.reservedUsdg : pos.reservedUsdg.mulDiv(sz, pos.size);

        // exit fill from the vAMM (closes are never bound-rejected)
        int256 delta = pos.isLong ? -int256(sz) : int256(sz);
        uint256 q;
        (q, r.fill) = VammMath.quote(p, m.params.depthUsd, ms.skew, delta);
        uint256 entryNotional;
        if (pos.isLong) {
            entryNotional = sz.mulDivUp(pos.entry, WAD);
            r.pnlUsd = int256(q) - int256(entryNotional);
        } else {
            entryNotional = sz.mulDiv(pos.entry, WAD);
            r.pnlUsd = int256(entryNotional) - int256(q);
        }
        if (block.timestamp - pos.openedAt < minHoldSec && r.pnlUsd > 0) r.pnlUsd = 0; // latency guard
        if (r.pnlUsd > int256(reservedPart * USDG_TO_USD)) r.pnlUsd = int256(reservedPart * USDG_TO_USD); // cap
        r.fundingUsd = VammMath.fundingOwed(pos.isLong, sz, pos.entry, ms.cumFunding - pos.fEntry);

        int256 gross = int256(marginPart * USDG_TO_USD) + r.pnlUsd - r.fundingUsd;
        (r.payoutUsdg, r.feeUsdg) =
            _settle(pos.market, pos.account, marginPart, gross, q.mulDivUp(m.params.openFeeBps, BPS));

        // book-keeping
        ms.skew += delta;
        if (pos.isLong) ms.oiLongUsd = ms.oiLongUsd > entryNotional ? ms.oiLongUsd - entryNotional : 0;
        else ms.oiShortUsd = ms.oiShortUsd > entryNotional ? ms.oiShortUsd - entryNotional : 0;
        vault.release(reservedPart);
        if (full) {
            delete _positions[id];
        } else {
            Position storage sp = _positions[id];
            sp.size -= sz;
            sp.marginUsdg -= marginPart;
            sp.reservedUsdg -= reservedPart;
        }
        if (calls != address(0)) ISquawkCallsHooks(calls).notifyPositionReduced(id);
        emit PositionDecreased(id, pos.account, sz, r.fill, p, r.pnlUsd, r.fundingUsd, r.feeUsdg, r.payoutUsdg, full);
    }

    /// @dev Net settlement against the vault. Payout goes only to the position's own account.
    function _settle(bytes32 marketId, address account, uint256 marginPart, int256 grossUsd, uint256 feeUsd)
        internal
        returns (uint256 payout, uint256 fee)
    {
        if (grossUsd <= 0) {
            if (grossUsd < 0) emit BadDebt(marketId, uint256(-grossUsd));
        } else {
            uint256 grossUsdg = uint256(grossUsd) / USDG_TO_USD; // floor (against trader)
            fee = feeUsd.divUp(USDG_TO_USD); // fees up
            if (fee > grossUsdg) fee = grossUsdg;
            payout = grossUsdg - fee;
        }
        uint256 out = payout + fee;
        if (out > marginPart) vault.payPerps(out - marginPart);
        else if (marginPart > out) usdg.safeTransfer(address(vault), marginPart - out);
        if (payout != 0) usdg.safeTransfer(account, payout);
        _payFee(0, fee, bytes32(0), false);
    }

    function _payFee(uint8 bucket, uint256 amountUsdg, bytes32 callId, bool isFade) internal {
        if (amountUsdg == 0) return;
        usdg.safeTransfer(address(feeRouter), amountUsdg);
        feeRouter.credit(bucket, usdg, amountUsdg, callId, isFade);
    }

    function _checkUsdgPeg() internal view {
        SquawkRegistry.TokenInfo memory t = registry.tokenInfo(usdg);
        if (t.feed == address(0)) return;
        (uint256 px,) = oracle.price(t.feed, t.maxAgeSec);
        uint256 dev = px > WAD ? px - WAD : WAD - px;
        if (dev * BPS > uint256(usdgDepegBps) * WAD) revert UsdgDepeg();
    }

    // ------------------------------------------------------------------ liquidation
    /// @notice Permissionless. Closes at index (no vAMM fill). Liquidator gets min(liqFeeBps × notional, equity⁺).
    function liquidate(uint256 id) external returns (uint256 liqFeeUsdg) {
        Position memory pos = _positions[id];
        if (pos.size == 0) revert NotLiquidatable();
        SquawkRegistry.Market memory m = registry.market(pos.market);
        heartbeat.beat();
        if (heartbeat.inGrace()) revert SequencerGrace();
        (uint256 p,) = oracle.price(m.feed, m.params.maxAgeCloseSec);
        _updateFunding(pos.market, p, m.params.depthUsd);
        MarketState storage ms = marketState[pos.market];

        int256 owed = VammMath.fundingOwed(pos.isLong, pos.size, pos.entry, ms.cumFunding - pos.fEntry);
        int256 pnl = VammMath.pnlAtIndex(pos.isLong, pos.size, pos.entry, p);
        int256 eq = VammMath.equity(pos.marginUsdg * USDG_TO_USD, pnl, pos.reservedUsdg * USDG_TO_USD, owed);
        if (eq >= int256(VammMath.maintenance(pos.size, p, m.params.mmrBps))) revert NotLiquidatable();

        if (eq > 0) {
            uint256 feeUsd = pos.size.mulDiv(p, WAD).mulDiv(liqFeeBps, BPS);
            if (feeUsd > uint256(eq)) feeUsd = uint256(eq);
            liqFeeUsdg = feeUsd / USDG_TO_USD;
            if (liqFeeUsdg > pos.marginUsdg) liqFeeUsdg = pos.marginUsdg;
        } else if (eq < 0) {
            emit BadDebt(pos.market, uint256(-eq));
        }

        ms.skew -= pos.isLong ? int256(pos.size) : -int256(pos.size);
        uint256 en = pos.size.mulDiv(pos.entry, WAD);
        if (pos.isLong) ms.oiLongUsd = ms.oiLongUsd > en ? ms.oiLongUsd - en : 0;
        else ms.oiShortUsd = ms.oiShortUsd > en ? ms.oiShortUsd - en : 0;
        vault.release(pos.reservedUsdg);
        delete _positions[id];

        if (pos.marginUsdg > liqFeeUsdg) usdg.safeTransfer(address(vault), pos.marginUsdg - liqFeeUsdg);
        if (liqFeeUsdg != 0) usdg.safeTransfer(msg.sender, liqFeeUsdg);
        emit Liquidated(id, msg.sender, p, eq, liqFeeUsdg);
    }
}
