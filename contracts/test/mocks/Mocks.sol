// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Test-only mocks. Never imported from src/.

import {
    IPoolManager,
    IUnlockCallback,
    PoolKey,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLib,
    BeforeSwapDelta,
    Currency,
    HookFlags
} from "../../src/interfaces/IV4.sol";

contract MockERC20 {
    string public name;
    string public symbol;
    uint8 public decimals;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory n, string memory s, uint8 d) {
        name = n;
        symbol = s;
        decimals = d;
    }

    function mint(address to, uint256 a) external {
        totalSupply += a;
        balanceOf[to] += a;
        emit Transfer(address(0), to, a);
    }

    function approve(address sp, uint256 a) external returns (bool) {
        allowance[msg.sender][sp] = a;
        emit Approval(msg.sender, sp, a);
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        emit Transfer(msg.sender, to, a);
        return true;
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        uint256 al = allowance[f][msg.sender];
        if (al != type(uint256).max) allowance[f][msg.sender] = al - a;
        balanceOf[f] -= a;
        balanceOf[to] += a;
        emit Transfer(f, to, a);
        return true;
    }
}

contract MockStockToken is MockERC20 {
    bool public oraclePaused;

    constructor() MockERC20("Tesla", "TSLA", 18) {}

    function setOraclePaused(bool p) external {
        oraclePaused = p;
    }
}

contract MockAggregator {
    uint8 public decimals = 8;
    string public description = "MOCK / USD";
    uint80 public roundId = 1;
    int256 public answer;
    uint256 public updatedAt;
    uint80 public answeredInRound = 1;

    constructor(int256 a) {
        answer = a;
        updatedAt = block.timestamp;
    }

    function set(int256 a, uint256 u) external {
        answer = a;
        updatedAt = u;
        roundId++;
        answeredInRound = roundId;
    }

    function setDecimals(uint8 d) external {
        decimals = d;
    }

    function setRounds(uint80 r, uint80 air) external {
        roundId = r;
        answeredInRound = air;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (roundId, answer, updatedAt, updatedAt, answeredInRound);
    }
}

interface IHookFull {
    function beforeInitialize(address, PoolKey calldata, uint160) external returns (bytes4);
    function beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
        external
        returns (bytes4, BeforeSwapDelta, uint24);
    function afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        external
        returns (bytes4, int128);
}

/// @notice Flash-accounting PoolManager stand-in: fixed-rate exact-input swaps, hook calls per address flags,
/// and a per-currency net delta that must be zero when `unlock` returns.
contract MockPoolManager is IPoolManager {
    using BalanceDeltaLib for BalanceDelta;

    mapping(bytes32 => uint256) public rate; // out per in, 1e18 (zeroForOne direction); default 1:1
    mapping(address => int256) public net; // >0 : PM is owed
    address[] internal touched;
    bool public unlocked;
    address internal syncedCurrency;
    uint256 internal syncedBalance;

    error NotSettled(address currency, int256 delta);
    error Locked();

    function setRate(PoolKey memory key, uint256 r) external {
        rate[keccak256(abi.encode(key))] = r;
    }

    function _touch(address c) internal {
        touched.push(c);
    }

    function _bal(address c) internal view returns (uint256) {
        return MockERC20(c).balanceOf(address(this));
    }

    function initialize(PoolKey memory key, uint160 sqrtPriceX96) external returns (int24) {
        if (uint160(address(key.hooks)) & HookFlags.BEFORE_INITIALIZE != 0) {
            IHookFull(address(key.hooks)).beforeInitialize(msg.sender, key, sqrtPriceX96);
        }
        return 0;
    }

    function unlock(bytes calldata data) external returns (bytes memory r) {
        if (unlocked) revert Locked();
        unlocked = true;
        r = IUnlockCallback(msg.sender).unlockCallback(data);
        for (uint256 i; i < touched.length; ++i) {
            if (net[touched[i]] != 0) revert NotSettled(touched[i], net[touched[i]]);
        }
        delete touched;
        unlocked = false;
    }

    function swap(PoolKey memory key, SwapParams memory p, bytes calldata hookData)
        external
        returns (BalanceDelta)
    {
        if (!unlocked) revert Locked();
        require(p.amountSpecified < 0, "mock: exact-in only");
        uint160 flags = uint160(address(key.hooks));
        if (flags & HookFlags.BEFORE_SWAP != 0) {
            IHookFull(address(key.hooks)).beforeSwap(msg.sender, key, p, hookData);
        }
        uint256 amtIn = uint256(-p.amountSpecified);
        uint256 r = rate[keccak256(abi.encode(key))];
        if (r == 0) r = 1e18;
        uint256 out = p.zeroForOne ? amtIn * r / 1e18 : amtIn * 1e18 / r;
        address cin = Currency.unwrap(p.zeroForOne ? key.currency0 : key.currency1);
        address cout = Currency.unwrap(p.zeroForOne ? key.currency1 : key.currency0);
        net[cin] += int256(amtIn);
        net[cout] -= int256(out);
        _touch(cin);
        _touch(cout);
        BalanceDelta d = p.zeroForOne
            ? BalanceDeltaLib.pack(-int128(int256(amtIn)), int128(int256(out)))
            : BalanceDeltaLib.pack(int128(int256(out)), -int128(int256(amtIn)));
        if (flags & HookFlags.AFTER_SWAP != 0) {
            (, int128 h) = IHookFull(address(key.hooks)).afterSwap(msg.sender, key, p, d, hookData);
            if (flags & HookFlags.AFTER_SWAP_RETURNS_DELTA != 0 && h != 0) {
                // swapper receives h less of the unspecified (output) currency; hook is credited h
                d = p.zeroForOne
                    ? BalanceDeltaLib.pack(d.amount0(), d.amount1() - h)
                    : BalanceDeltaLib.pack(d.amount0() - h, d.amount1());
            }
        }
        return d;
    }

    function sync(Currency c) external {
        syncedCurrency = Currency.unwrap(c);
        syncedBalance = _bal(syncedCurrency);
    }

    function settle() external payable returns (uint256 paid) {
        paid = _bal(syncedCurrency) - syncedBalance;
        net[syncedCurrency] -= int256(paid);
        _touch(syncedCurrency);
        syncedCurrency = address(0);
    }

    function take(Currency c, address to, uint256 amount) external {
        address t = Currency.unwrap(c);
        net[t] += int256(amount);
        _touch(t);
        MockERC20(t).transfer(to, amount);
    }
}
