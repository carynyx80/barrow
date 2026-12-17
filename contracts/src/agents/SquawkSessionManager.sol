// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {SquawkAccount} from "../core/SquawkAccount.sol";
import {SquawkCalls} from "../core/SquawkCalls.sol";
import {SquawkRegistry} from "../core/SquawkRegistry.sol";
import {SquawkPerps} from "../perps/SquawkPerps.sol";
import {SquawkOracle} from "../perps/SquawkOracle.sol";
import {SwapRequest} from "../spot/SquawkRouter.sol";
import {FullMath} from "../lib/FullMath.sol";
import {Currency} from "../interfaces/IV4.sol";

/// @title SquawkSessionManager — session keys that trade, never take (spec §9.3).
/// @notice Typed trade functions only. There is NO function here that moves tokens to any address:
/// every call goes to a SquawkAccount trade selector, and the account's withdraw selectors require
/// `msg.sender == owner` (this contract is never an owner).
contract SquawkSessionManager is Governed {
    using FullMath for uint256;

    uint8 public constant SCOPE_SPOT = 1;
    uint8 public constant SCOPE_PERP_OPEN = 2;
    uint8 public constant SCOPE_PERP_CLOSE = 4;
    uint8 public constant SCOPE_COPY = 8;
    uint8 public constant SCOPE_FADE = 16;
    uint256 public constant MAX_OPEN_TRACKED = 16;

    struct Session {
        address key;
        address account;
        uint64 validAfter;
        uint64 expiry;
        bytes32[] markets; // perp market ids and/or spot pool path hashes
        uint128 maxOrderUsd; // USD × 1e18
        uint8 maxLeverage;
        uint128 maxDailyLossUsd; // USD × 1e18
        uint16 maxSlippageBps;
        uint32 maxOrdersPerHour;
        uint8 scopes;
        bool revoked;
    }

    SquawkPerps public immutable perps;
    SquawkCalls public immutable calls;
    SquawkRegistry public immutable registry;
    SquawkOracle public immutable oracle;

    uint32 public maxSessionSec = 30 days;
    uint128 public maxOrderUsdCap = 500e18; // tier-0 agent cap (§10.3); SquawkTiers not wired yet
    uint128 public maxDailyLossCap = 200e18;
    uint8 public maxLeverageCap = 10;

    mapping(address => uint256) public nonces; // account => nonce (revokeAll bumps)
    mapping(address => mapping(uint256 => mapping(address => Session))) internal _sessions;
    mapping(address => mapping(uint256 => mapping(address => mapping(bytes32 => bool)))) internal _marketOk;
    // usage, keyed by (account, nonce, key)
    mapping(bytes32 => mapping(uint256 => uint32)) public ordersInHour; // sid => hour => count
    mapping(bytes32 => mapping(uint256 => uint256)) public realisedLossUsd; // sid => day => loss+fees
    mapping(bytes32 => uint256[]) internal _openPositions; // sid => perps ids opened by this key

    event SessionGranted(address indexed account, address indexed key, uint256 nonce, uint64 expiry, uint8 scopes);
    event SessionRevoked(address indexed account, address indexed key, uint256 nonce);
    event SessionsRevokedAll(address indexed account, uint256 newNonce);
    event SessionUsed(address indexed account, address indexed key, bytes4 action, bytes32 market, uint256 sizeUsd);

    error NotAccountOwner();
    error BadSession();
    error SessionInactive();
    error ScopeDenied();
    error MarketDenied();
    error OrderTooLarge();
    error LeverageTooHigh();
    error SlippageTooHigh();
    error RateLimited();
    error DailyLossCap(uint256 lossUsd, uint256 capUsd);
    error TooManyOpen();
    error NoFeed();

    constructor(
        address governor_,
        address guardian_,
        SquawkPerps perps_,
        SquawkCalls calls_,
        SquawkRegistry registry_,
        SquawkOracle oracle_
    ) Governed(governor_, guardian_) {
        perps = perps_;
        calls = calls_;
        registry = registry_;
        oracle = oracle_;
    }

    function setCaps(uint32 maxSessionSec_, uint128 maxOrderUsdCap_, uint128 maxDailyLossCap_, uint8 maxLev)
        external
        onlyGovernor
    {
        _bound(maxSessionSec_, 1 hours, 30 days);
        _bound(maxOrderUsdCap_, 1e18, 25_000e18);
        _bound(maxDailyLossCap_, 1e18, 5_000e18);
        _bound(maxLev, 1, 25);
        maxSessionSec = maxSessionSec_;
        maxOrderUsdCap = maxOrderUsdCap_;
        maxDailyLossCap = maxDailyLossCap_;
        maxLeverageCap = maxLev;
    }

    // ------------------------------------------------------------------ owner side
    function grant(Session calldata s) external {
        if (SquawkAccount(s.account).owner() != msg.sender) revert NotAccountOwner();
        if (s.key == address(0) || s.key == msg.sender) revert BadSession();
        if (s.expiry <= block.timestamp || s.expiry <= s.validAfter) revert BadSession();
        if (s.expiry > block.timestamp + maxSessionSec) revert BadSession();
        if (s.maxOrderUsd == 0 || s.maxOrderUsd > maxOrderUsdCap) revert BadSession();
        if (s.maxDailyLossUsd == 0 || s.maxDailyLossUsd > maxDailyLossCap) revert BadSession();
        if (s.maxLeverage == 0 || s.maxLeverage > maxLeverageCap) revert BadSession();
        if (s.maxSlippageBps == 0 || s.maxSlippageBps > 1000) revert BadSession();
        if (s.maxOrdersPerHour == 0 || s.revoked) revert BadSession();
        uint256 n = nonces[s.account];
        Session storage st = _sessions[s.account][n][s.key];
        // clear previous market allow-list for this key
        for (uint256 i; i < st.markets.length; ++i) {
            _marketOk[s.account][n][s.key][st.markets[i]] = false;
        }
        _sessions[s.account][n][s.key] = s;
        for (uint256 i; i < s.markets.length; ++i) {
            _marketOk[s.account][n][s.key][s.markets[i]] = true;
        }
        emit SessionGranted(s.account, s.key, n, s.expiry, s.scopes);
    }

    function revoke(address account, address key) external {
        if (SquawkAccount(account).owner() != msg.sender) revert NotAccountOwner();
        _sessions[account][nonces[account]][key].revoked = true;
        emit SessionRevoked(account, key, nonces[account]);
    }

    function revokeAll(address account) external {
        if (SquawkAccount(account).owner() != msg.sender) revert NotAccountOwner();
        emit SessionsRevokedAll(account, ++nonces[account]);
    }

    // ------------------------------------------------------------------ views
    function getSession(address account, address key) external view returns (Session memory) {
        return _sessions[account][nonces[account]][key];
    }

    function sessionId(address account, address key) public view returns (bytes32) {
        return keccak256(abi.encode(account, nonces[account], key));
    }

    /// @notice Today's loss for this key: realised loss + fees + unrealised loss (at index) of open positions it opened.
    function dailyLoss(address account, address key) public view returns (uint256 loss) {
        bytes32 sid = sessionId(account, key);
        loss = realisedLossUsd[sid][block.timestamp / 1 days];
        uint256[] storage ids = _openPositions[sid];
        for (uint256 i; i < ids.length; ++i) {
            if (perps.positionOwner(ids[i]) != account) continue;
            int256 u = perps.unrealisedPnl(ids[i]);
            if (u < 0) loss += uint256(-u);
        }
    }

    // ------------------------------------------------------------------ internals
    function _load(address account, uint8 scope) internal view returns (Session storage s) {
        s = _sessions[account][nonces[account]][msg.sender];
        if (s.key != msg.sender || s.account != account || s.revoked) revert SessionInactive();
        if (block.timestamp < s.validAfter || block.timestamp > s.expiry) revert SessionInactive();
        if (s.scopes & scope == 0) revert ScopeDenied();
    }

    function _marketAllowed(address account, bytes32 market) internal view {
        if (!_marketOk[account][nonces[account]][msg.sender][market]) revert MarketDenied();
    }

    function _countOrder(Session storage s, bytes32 sid) internal {
        uint256 hour = block.timestamp / 3600;
        if (++ordersInHour[sid][hour] > s.maxOrdersPerHour) revert RateLimited();
    }

    function _riskChecks(Session storage s, address account, bytes32 sid, uint256 sizeUsd) internal {
        if (sizeUsd > s.maxOrderUsd) revert OrderTooLarge();
        _countOrder(s, sid);
        uint256 loss = dailyLoss(account, msg.sender);
        if (loss >= s.maxDailyLossUsd) revert DailyLossCap(loss, s.maxDailyLossUsd);
    }

    function _perpChecks(Session storage s, bytes32 market, bool isLong, uint256 sizeUsd, uint256 marginUsdg)
        internal
        view
    {
        // leverage (ceil) ≤ session max
        if (sizeUsd > uint256(marginUsdg) * 1e12 * s.maxLeverage) revert LeverageTooHigh();
        // vAMM premium ≤ session slippage
        (,, uint256 premiumBps,) = perps.quoteOpen(market, isLong, sizeUsd);
        if (premiumBps > s.maxSlippageBps) revert SlippageTooHigh();
    }

    function _track(bytes32 sid, uint256 id, uint256 marginIn) internal {
        uint256[] storage ids = _openPositions[sid];
        // prune closed / liquidated
        for (uint256 i; i < ids.length;) {
            if (perps.positionOwner(ids[i]) == address(0)) {
                ids[i] = ids[ids.length - 1];
                ids.pop();
            } else {
                ++i;
            }
        }
        if (ids.length >= MAX_OPEN_TRACKED) revert TooManyOpen();
        ids.push(id);
        // fees paid at open count towards the daily loss
        uint256 fee = marginIn - perps.position(id).marginUsdg;
        realisedLossUsd[sid][block.timestamp / 1 days] += fee * 1e12;
    }

    function _recordClose(bytes32 sid, SquawkPerps.CloseResult memory r) internal {
        int256 net = r.pnlUsd - r.fundingUsd - int256(r.feeUsdg * 1e12);
        if (net < 0) realisedLossUsd[sid][block.timestamp / 1 days] += uint256(-net);
    }

    // ------------------------------------------------------------------ typed trade functions
    function openPerp(address account, SquawkPerps.OpenParams calldata o) external returns (uint256 id) {
        Session storage s = _load(account, SCOPE_PERP_OPEN);
        if (o.callId != bytes32(0)) revert ScopeDenied(); // copies go through copy()/fade()
        _marketAllowed(account, o.market);
        bytes32 sid = sessionId(account, msg.sender);
        _riskChecks(s, account, sid, o.sizeUsd);
        _perpChecks(s, o.market, o.isLong, o.sizeUsd, o.marginUsdg);
        (id,) = SquawkAccount(account).perpOpen(o, false, bytes32(0));
        _track(sid, id, o.marginUsdg);
        emit SessionUsed(account, msg.sender, this.openPerp.selector, o.market, o.sizeUsd);
    }

    function addMarginFromAccount(address account, uint256 id, uint256 amountUsdg) external {
        _load(account, SCOPE_PERP_OPEN);
        SquawkAccount(account).perpAddMargin(id, amountUsdg);
        emit SessionUsed(account, msg.sender, this.addMarginFromAccount.selector, bytes32(0), amountUsdg);
    }

    /// @notice Reduce / close are always allowed (never blocked by the daily loss cap).
    function reduce(address account, uint256 id, uint256 sizeDelta) external {
        _load(account, SCOPE_PERP_CLOSE);
        SquawkPerps.CloseResult memory r = SquawkAccount(account).perpReduce(id, sizeDelta);
        _recordClose(sessionId(account, msg.sender), r);
        emit SessionUsed(account, msg.sender, this.reduce.selector, bytes32(id), sizeDelta);
    }

    function close(address account, uint256 id) external {
        _load(account, SCOPE_PERP_CLOSE);
        SquawkPerps.CloseResult memory r = SquawkAccount(account).perpClose(id);
        _recordClose(sessionId(account, msg.sender), r);
        emit SessionUsed(account, msg.sender, this.close.selector, bytes32(id), 0);
    }

    function copy(address account, bytes32 callId, uint256 sizeUsd, uint256 marginUsdg, uint256 limitPrice)
        external
        returns (uint256)
    {
        return _copyOrFade(account, callId, false, sizeUsd, marginUsdg, limitPrice);
    }

    function fade(address account, bytes32 callId, uint256 sizeUsd, uint256 marginUsdg, uint256 limitPrice)
        external
        returns (uint256)
    {
        return _copyOrFade(account, callId, true, sizeUsd, marginUsdg, limitPrice);
    }

    function _copyOrFade(
        address account,
        bytes32 callId,
        bool isFade,
        uint256 sizeUsd,
        uint256 marginUsdg,
        uint256 limitPrice
    ) internal returns (uint256 id) {
        Session storage s = _load(account, isFade ? SCOPE_FADE : SCOPE_COPY);
        SquawkCalls.Call memory c = calls.getCall(callId);
        _marketAllowed(account, c.market);
        bytes32 sid = sessionId(account, msg.sender);
        _riskChecks(s, account, sid, sizeUsd);
        bool isLong = (c.side == 0) != isFade;
        _perpChecks(s, c.market, isLong, sizeUsd, marginUsdg);
        id = SquawkAccount(account).copyPerp(callId, isFade, sizeUsd, marginUsdg, limitPrice);
        _track(sid, id, marginUsdg);
        emit SessionUsed(account, msg.sender, isFade ? this.fade.selector : this.copy.selector, c.market, sizeUsd);
    }

    /// @notice Spot swap. Forces 0 < maxOracleDevBps ≤ session.maxSlippageBps; output always to the account.
    function swap(address account, SwapRequest calldata r) external returns (uint256 out) {
        Session storage s = _load(account, SCOPE_SPOT);
        if (r.maxOracleDevBps == 0 || r.maxOracleDevBps > s.maxSlippageBps) revert SlippageTooHigh();
        if (r.callId != bytes32(0)) revert ScopeDenied();
        _marketAllowed(account, keccak256(abi.encode(r.path, r.zeroForOne)));
        address tIn = Currency.unwrap(r.zeroForOne[0] ? r.path[0].currency0 : r.path[0].currency1);
        SquawkRegistry.TokenInfo memory t = registry.tokenInfo(tIn);
        if (t.feed == address(0)) revert NoFeed();
        (uint256 px,) = oracle.price(t.feed, t.maxAgeSec);
        uint256 usd = uint256(r.amountIn).mulDiv(px, 10 ** t.decimals);
        bytes32 sid = sessionId(account, msg.sender);
        _riskChecks(s, account, sid, usd);
        (out,) = SquawkAccount(account).swap(r, false);
        emit SessionUsed(account, msg.sender, this.swap.selector, bytes32(0), usd);
    }
}
