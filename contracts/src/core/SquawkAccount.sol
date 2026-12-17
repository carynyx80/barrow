// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SquawkRegistry} from "./SquawkRegistry.sol";
import {SquawkCalls} from "./SquawkCalls.sol";
import {SquawkRouter, SwapRequest} from "../spot/SquawkRouter.sol";
import {SquawkPerps} from "../perps/SquawkPerps.sol";
import {SquawkOracle} from "../perps/SquawkOracle.sol";
import {SafeTransfer} from "../lib/SafeTransfer.sol";
import {FullMath} from "../lib/FullMath.sol";
import {Currency} from "../interfaces/IV4.sol";

/// @title SquawkAccount — one self-custodial account for spot and perps (spec §4).
/// @notice EIP-1167 clone; `owner` set once at creation, never changeable. No proxy, no upgrade, no admin.
/// There is NO generic `execute(target, data)` — only typed functions. Tokens leave the account only:
///   - to `owner` (withdraw / withdrawTo, owner direct call only),
///   - to the PoolManager during swap settlement (pulled by SquawkRouter within `swap`),
///   - to SquawkPerps as margin, and to SquawkFeeRouter as fees (pulled within the same typed call).
/// Approvals are set to the exact amount for the duration of one call and reset to zero afterwards.
contract SquawkAccount {
    using SafeTransfer for address;
    using FullMath for uint256;

    SquawkRegistry public immutable registry;
    SquawkRouter public immutable router;
    SquawkPerps public immutable perps;
    SquawkCalls public immutable calls;
    SquawkOracle public immutable oracle;
    address public immutable sessionManager;
    address public immutable factory;
    address public immutable usdg;

    address public owner;
    bool public sessionManagerApproved;

    event Deposited(address indexed token, address indexed from, uint256 amount);
    event Withdrawn(address indexed token, address indexed to, uint256 amount);
    event SessionManagerApproval(bool approved);
    event Swapped(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);

    error AlreadyInitialised();
    error NotFactory();
    error NotOwner();
    error NotAuthorised();
    error TokenNotUsable();
    error WrongVenue();
    error PathMismatch();
    error NoUsdValue();

    constructor(
        SquawkRegistry registry_,
        SquawkRouter router_,
        SquawkPerps perps_,
        SquawkCalls calls_,
        SquawkOracle oracle_,
        address sessionManager_,
        address factory_,
        address usdg_
    ) {
        registry = registry_;
        router = router_;
        perps = perps_;
        calls = calls_;
        oracle = oracle_;
        sessionManager = sessionManager_;
        factory = factory_;
        usdg = usdg_;
        owner = address(0xdead); // lock the implementation itself
    }

    function initialize(address owner_) external {
        if (msg.sender != factory) revert NotFactory();
        if (owner != address(0)) revert AlreadyInitialised();
        owner = owner_;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyTrader() {
        if (msg.sender != owner && !(msg.sender == sessionManager && sessionManagerApproved)) revert NotAuthorised();
        _;
    }

    // ------------------------------------------------------------------ custody
    function deposit(address token, uint256 amount) external {
        if (!registry.isTokenUsable(token)) revert TokenNotUsable();
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(token, msg.sender, amount);
    }

    /// @notice Sends to `owner` only — there is no `to` parameter.
    function withdraw(address token, uint256 amount) external onlyOwner {
        token.safeTransfer(owner, amount);
        emit Withdrawn(token, owner, amount);
    }

    /// @notice Owner-only direct call. The session manager is never the owner, so it can never reach this.
    function withdrawTo(address token, uint256 amount, address to) external onlyOwner {
        token.safeTransfer(to, amount);
        emit Withdrawn(token, to, amount);
    }

    function setSessionManagerApproval(bool approved) external onlyOwner {
        sessionManagerApproved = approved;
        emit SessionManagerApproval(approved);
    }

    // ------------------------------------------------------------------ spot
    function swap(SwapRequest calldata r, bool postCall) external onlyTrader returns (uint256 out, bytes32 callId) {
        out = _swap(r);
        if (postCall) callId = _postSpot(r, out);
    }

    function _tokenIn(SwapRequest calldata r) internal pure returns (address) {
        return Currency.unwrap(r.zeroForOne[0] ? r.path[0].currency0 : r.path[0].currency1);
    }

    function _tokenOut(SwapRequest calldata r) internal pure returns (address) {
        uint256 n = r.path.length - 1;
        return Currency.unwrap(r.zeroForOne[n] ? r.path[n].currency1 : r.path[n].currency0);
    }

    function _swap(SwapRequest calldata r) internal returns (uint256 out) {
        address tIn = _tokenIn(r);
        tIn.safeApprove(address(router), r.amountIn);
        out = router.swap(r); // router sends output to msg.sender == this account (hard-wired)
        tIn.safeApprove(address(router), 0);
        emit Swapped(tIn, _tokenOut(r), r.amountIn, out);
    }

    function _usdValue(address token, uint256 amount) internal view returns (uint256 usd, uint256 px) {
        SquawkRegistry.TokenInfo memory t = registry.tokenInfo(token);
        if (t.feed == address(0)) return (0, 0);
        (px,) = oracle.price(t.feed, t.maxAgeSec);
        usd = amount.mulDiv(px, 10 ** t.decimals);
    }

    function _postSpot(SwapRequest calldata r, uint256 out) internal returns (bytes32) {
        (uint256 usd,) = _usdValue(_tokenIn(r), r.amountIn);
        (uint256 usdOut, uint256 pxOut) = _usdValue(_tokenOut(r), out);
        if (usd == 0) usd = usdOut;
        if (usd == 0) revert NoUsdValue();
        return calls.post(
            SquawkCalls.PostParams({
                gangId: r.gangId,
                venue: 0,
                market: keccak256(abi.encode(r.path, r.zeroForOne)),
                side: 2, // BUY tokenOut along this path
                sizeUsd: usd,
                fill: uint256(r.amountIn).mulDiv(1e18, out),
                indexAtPost: pxOut,
                leverage: 1,
                positionId: 0
            })
        );
    }

    /// @notice Copy (same path) or fade (any allow-listed path, using own inventory) a SPOT call.
    function copySpot(bytes32 callId, bool isFade, SwapRequest calldata r) external onlyTrader returns (uint256 out) {
        (uint256 usd,) = _usdValue(_tokenIn(r), r.amountIn);
        if (usd == 0) revert NoUsdValue();
        SquawkCalls.Call memory c = calls.registerCopy(callId, isFade, usd);
        if (c.venue != 0) revert WrongVenue();
        if (r.callId != callId) revert PathMismatch();
        if (!isFade && keccak256(abi.encode(r.path, r.zeroForOne)) != c.market) revert PathMismatch();
        out = _swap(r);
    }

    // ------------------------------------------------------------------ perps
    function perpOpen(SquawkPerps.OpenParams calldata o, bool postCall, bytes32 gangId)
        external
        onlyTrader
        returns (uint256 id, bytes32 callId)
    {
        id = _open(o);
        if (postCall) callId = _postPerp(id, gangId);
    }

    function _open(SquawkPerps.OpenParams memory o) internal returns (uint256 id) {
        usdg.safeApprove(address(perps), o.marginUsdg);
        id = perps.open(o);
        usdg.safeApprove(address(perps), 0);
    }

    function _postPerp(uint256 id, bytes32 gangId) internal returns (bytes32) {
        SquawkPerps.Position memory p = perps.position(id);
        uint256 notional = p.size.mulDiv(p.entry, 1e18);
        return calls.post(
            SquawkCalls.PostParams({
                gangId: gangId,
                venue: 1,
                market: p.market,
                side: p.isLong ? 0 : 1,
                sizeUsd: notional,
                fill: p.entry,
                indexAtPost: notional.mulDiv(1e18, p.size), // ≈ fill; exact index is in PositionOpened
                leverage: uint8(notional.divUp(p.marginUsdg * 1e12)),
                positionId: id
            })
        );
    }

    /// @notice Copy / fade a PERP call at the price now (§8.2). Leverage is bounded by the copier's market limits.
    function copyPerp(bytes32 callId, bool isFade, uint256 sizeUsd, uint256 marginUsdg, uint256 limitPrice)
        external
        onlyTrader
        returns (uint256 id)
    {
        SquawkCalls.Call memory c = calls.registerCopy(callId, isFade, sizeUsd);
        if (c.venue != 1) revert WrongVenue();
        bool callLong = c.side == 0;
        id = _open(
            SquawkPerps.OpenParams({
                market: c.market,
                isLong: isFade ? !callLong : callLong,
                marginUsdg: marginUsdg,
                sizeUsd: sizeUsd,
                limitPrice: limitPrice,
                callId: callId,
                isFade: isFade
            })
        );
    }

    function perpReduce(uint256 id, uint256 sizeDelta) external onlyTrader returns (SquawkPerps.CloseResult memory) {
        return perps.reduce(id, sizeDelta);
    }

    function perpClose(uint256 id) external onlyTrader returns (SquawkPerps.CloseResult memory) {
        return perps.close(id);
    }

    function perpAddMargin(uint256 id, uint256 amountUsdg) external onlyTrader {
        usdg.safeApprove(address(perps), amountUsdg);
        perps.addMargin(id, amountUsdg);
        usdg.safeApprove(address(perps), 0);
    }
}
