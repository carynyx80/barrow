// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {IERC20Metadata} from "../interfaces/IERC20.sol";
import {IAggregatorV3} from "../interfaces/IChainlink.sol";
import {PoolKey, Currency, PoolIdLib} from "../interfaces/IV4.sol";

/// @title SquawkRegistry — tokens, constant deny list, v4 pools and perp markets (spec §5).
/// @notice Governor-only writes with on-chain checks; guardian may only pause.
contract SquawkRegistry is Governed {
    using PoolIdLib for PoolKey;

    enum TokenRole {
        COLLATERAL,
        SPOT,
        STOCK
    }

    enum MarketKind {
        CRYPTO,
        EQUITY,
        ETF
    }

    enum MarketState {
        NONE,
        OPEN,
        CLOSE_ONLY,
        HALTED
    }

    struct TokenInfo {
        bool allowed;
        bool paused;
        uint8 decimals;
        TokenRole role;
        address feed; // optional USD feed (8 decimals)
        uint32 maxAgeSec; // staleness bound for that feed
        uint128 capUsd; // whole USD
        bytes32 codehash;
    }

    struct PoolInfo {
        bool allowed;
        uint128 minLiquidity;
    }

    struct MarketParams {
        uint256 depthUsd; // D, USD × 1e18
        uint16 maxSkewBps; // maxSkewFrac in bps (≤ 500)
        uint16 maxPremiumBps; // ≤ 1000
        uint16 openFeeBps; // 2..30
        uint16 mmrBps; // maintenance margin
        uint16 maxLeverage; // ≤ hard bound per kind
        uint16 oiCapBps; // per-side OI cap as bps of vault assets
        uint32 maxAgeOpenSec;
        uint32 maxAgeCloseSec;
    }

    struct Market {
        address feed;
        MarketKind kind;
        MarketState state;
        address stockToken; // optional
        MarketParams params;
    }

    // ---- constant deny list (packages/config/src/denylist.ts) ----
    address internal constant DENY_0 = 0x6a45E05B82FE3cA90e92a8b6801E27d38F41D101; // impostor WBTC (18 dec)
    address internal constant DENY_1 = 0xd3FCec4E6C6bF5D7369A912Dd52AB810F9b266d1; // empty cbBTC look-alike
    address internal constant DENY_2 = 0x3BdE42a1dA8F1D95564f2c4a51a0cF73a725674C; // "USD₮0" no code on 4663
    address internal constant DENY_3 = 0x1c8a973a8788C4A57371BEd1611830a83FD580F4; // GME look-alike
    address internal constant DENY_4 = 0xFED508E349C47F669E57c1A1Ba476E5E0e6b918e; // DJT look-alike
    address internal constant DENY_5 = 0xC7C2a1DbA2d58354F4DE66869D607BEC64Cfdff7; // GME/DJT look-alike

    mapping(address => TokenInfo) internal _tokens;
    mapping(bytes32 => PoolInfo) public pools;
    mapping(address => bool) public allowedHooks;
    mapping(bytes32 => Market) internal _markets;
    bytes32[] public marketIds;

    event TokenAdded(address indexed token, uint8 decimals, address feed, TokenRole role, uint128 capUsd, bytes32 codehash);
    event TokenPaused(address indexed token, bool paused);
    event PoolAdded(bytes32 indexed poolId, PoolKey key, uint128 minLiquidity);
    event PoolRemoved(bytes32 indexed poolId);
    event HookAllowed(address indexed hook, bool allowed);
    event MarketAdded(bytes32 indexed id, address feed, MarketKind kind, address stockToken);
    event MarketParamsSet(bytes32 indexed id, MarketParams params);
    event MarketStateSet(bytes32 indexed id, MarketState state);

    error Denied(address token);
    error DecimalsMismatch();
    error CodehashMismatch();
    error FeedDecimalsNot8();
    error UnknownToken(address token);
    error UnknownHook(address hook);
    error NativeNotAllowed();
    error MarketExists();
    error UnknownMarket();
    error BadParams();

    constructor(address governor_, address guardian_) Governed(governor_, guardian_) {}

    // ------------------------------------------------------------------ deny list
    function isDenied(address token) public pure returns (bool) {
        return token == DENY_0 || token == DENY_1 || token == DENY_2 || token == DENY_3 || token == DENY_4
            || token == DENY_5;
    }

    function denyList() external pure returns (address[6] memory list) {
        list = [DENY_0, DENY_1, DENY_2, DENY_3, DENY_4, DENY_5];
    }

    // ------------------------------------------------------------------ tokens
    function addToken(
        address token,
        uint8 decimals_,
        address feed,
        uint32 maxAgeSec,
        TokenRole role,
        uint128 capUsd,
        bytes32 codehash
    ) external onlyGovernor {
        if (token == address(0)) revert NativeNotAllowed();
        if (isDenied(token)) revert Denied(token);
        if (IERC20Metadata(token).decimals() != decimals_) revert DecimalsMismatch();
        if (token.codehash != codehash) revert CodehashMismatch();
        if (feed != address(0)) {
            if (IAggregatorV3(feed).decimals() != 8) revert FeedDecimalsNot8();
            if (maxAgeSec == 0) revert BadParams();
        }
        _tokens[token] = TokenInfo({
            allowed: true,
            paused: false,
            decimals: decimals_,
            role: role,
            feed: feed,
            maxAgeSec: maxAgeSec,
            capUsd: capUsd,
            codehash: codehash
        });
        emit TokenAdded(token, decimals_, feed, role, capUsd, codehash);
    }

    function setTokenPaused(address token, bool paused) external {
        // guardian may pause; only governor may unpause
        if (paused) {
            if (msg.sender != guardian && msg.sender != governor) revert NotGuardian();
        } else if (msg.sender != governor) {
            revert NotGovernor();
        }
        if (!_tokens[token].allowed) revert UnknownToken(token);
        _tokens[token].paused = paused;
        emit TokenPaused(token, paused);
    }

    /// @notice Keeper/anyone: re-check a token's codehash; returns false on drift (guardian then pauses).
    function codehashMatches(address token) external view returns (bool) {
        return token.codehash == _tokens[token].codehash;
    }

    function tokenInfo(address token) external view returns (TokenInfo memory) {
        return _tokens[token];
    }

    /// @notice Usable for deposits and swaps: allow-listed, not paused, not denied.
    function isTokenUsable(address token) public view returns (bool) {
        TokenInfo storage t = _tokens[token];
        return t.allowed && !t.paused && !isDenied(token);
    }

    // ------------------------------------------------------------------ hooks / pools
    function setHookAllowed(address hook, bool allowed) external onlyGovernor {
        allowedHooks[hook] = allowed;
        emit HookAllowed(hook, allowed);
    }

    function addPool(PoolKey calldata key, uint128 minLiquidity) external onlyGovernor {
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        if (c0 == address(0) || c1 == address(0)) revert NativeNotAllowed();
        if (isDenied(c0)) revert Denied(c0);
        if (isDenied(c1)) revert Denied(c1);
        if (!_tokens[c0].allowed) revert UnknownToken(c0);
        if (!_tokens[c1].allowed) revert UnknownToken(c1);
        address hook = address(key.hooks);
        if (hook != address(0) && !allowedHooks[hook]) revert UnknownHook(hook);
        bytes32 id = key.toId();
        pools[id] = PoolInfo({allowed: true, minLiquidity: minLiquidity});
        emit PoolAdded(id, key, minLiquidity);
    }

    function removePool(bytes32 poolId) external onlyGuardianOrGovernor {
        pools[poolId].allowed = false;
        emit PoolRemoved(poolId);
    }

    function isPoolAllowed(PoolKey calldata key) external view returns (bool) {
        return pools[key.toId()].allowed;
    }

    // ------------------------------------------------------------------ markets
    function hardMaxLeverage(MarketKind kind) public pure returns (uint16) {
        return kind == MarketKind.CRYPTO ? 25 : 5;
    }

    function addMarket(bytes32 id, address feed, MarketKind kind, address stockToken, MarketParams calldata p)
        external
        onlyGovernor
    {
        if (_markets[id].state != MarketState.NONE) revert MarketExists();
        if (feed == address(0)) revert BadParams();
        if (IAggregatorV3(feed).decimals() != 8) revert FeedDecimalsNot8();
        if (stockToken != address(0) && isDenied(stockToken)) revert Denied(stockToken);
        _checkParams(kind, p);
        _markets[id] = Market({feed: feed, kind: kind, state: MarketState.OPEN, stockToken: stockToken, params: p});
        marketIds.push(id);
        emit MarketAdded(id, feed, kind, stockToken);
        emit MarketParamsSet(id, p);
    }

    function setMarketParams(bytes32 id, MarketParams calldata p) external onlyGovernor {
        Market storage m = _markets[id];
        if (m.state == MarketState.NONE) revert UnknownMarket();
        _checkParams(m.kind, p);
        m.params = p;
        emit MarketParamsSet(id, p);
    }

    /// @notice Guardian may move a market to CLOSE_ONLY or HALTED; only the governor may re-open.
    function setMarketState(bytes32 id, MarketState state) external {
        Market storage m = _markets[id];
        if (m.state == MarketState.NONE || state == MarketState.NONE) revert UnknownMarket();
        if (state == MarketState.OPEN) {
            if (msg.sender != governor) revert NotGovernor();
        } else if (msg.sender != guardian && msg.sender != governor) {
            revert NotGuardian();
        }
        m.state = state;
        emit MarketStateSet(id, state);
    }

    function market(bytes32 id) external view returns (Market memory) {
        return _markets[id];
    }

    function marketCount() external view returns (uint256) {
        return marketIds.length;
    }

    function _checkParams(MarketKind kind, MarketParams calldata p) internal pure {
        if (p.depthUsd < 250_000e18 || p.depthUsd > 160_000_000e18) revert BadParams(); // $4M×0.25 .. $40M×4
        if (p.maxSkewBps == 0 || p.maxSkewBps > 500) revert BadParams();
        if (p.maxPremiumBps == 0 || p.maxPremiumBps > 1000) revert BadParams();
        if (p.openFeeBps < 2 || p.openFeeBps > 30) revert BadParams();
        if (p.maxLeverage == 0 || p.maxLeverage > hardMaxLeverage(kind)) revert BadParams();
        // maintenance must sit strictly below initial margin
        if (p.mmrBps == 0 || uint256(p.mmrBps) * p.maxLeverage >= 10_000) revert BadParams();
        if (p.oiCapBps == 0 || p.oiCapBps > 5000) revert BadParams();
        if (p.maxAgeOpenSec == 0 || p.maxAgeCloseSec < p.maxAgeOpenSec) revert BadParams();
    }
}
