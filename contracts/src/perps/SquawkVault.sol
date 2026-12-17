// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {IERC20} from "../interfaces/IERC20.sol";
import {SafeTransfer} from "../lib/SafeTransfer.sol";
import {FullMath} from "../lib/FullMath.sol";

/// @title SquawkVault — LP vault over USDG ("sqLP"), ERC-4626-like (spec §7.5).
/// @notice Deposits any time (capped). Withdrawals: requestRedeem → cooldown → claim at claim-time NAV, limited
/// to unreserved assets. The vault is the counterparty of perps; `reserve` backs the profit cap (solvency by
/// construction: reserved ≤ maxUtilisation × assets). V-P1: free assets ≥ 0.
/// Simplification (documented in README): NAV = USDG balance; unrealised trader PnL and cbBTC are not yet in NAV.
contract SquawkVault is Governed {
    using SafeTransfer for address;
    using FullMath for uint256;

    string public constant name = "Squawk LP";
    string public constant symbol = "sqLP";
    uint8 public constant decimals = 6;
    uint256 internal constant VIRTUAL_SHARES = 1e6; // inflation-attack offset
    uint256 internal constant VIRTUAL_ASSETS = 1;

    address public immutable asset; // USDG
    address public perps;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    uint256 public totalReserved;
    uint256 public depositCap = 500_000e6;
    uint16 public maxUtilisationBps = 8000;
    uint32 public cooldownSec = 24 hours;

    struct Request {
        uint256 shares;
        uint64 readyAt;
    }

    mapping(address => Request) public requests;
    uint256 public totalPendingShares;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares);
    event RedeemRequested(address indexed owner, uint256 shares, uint64 readyAt);
    event Withdraw(address indexed owner, address indexed receiver, uint256 assets, uint256 shares);
    event Reserved(uint256 amount, uint256 totalReserved);
    event Released(uint256 amount, uint256 totalReserved);
    event PaidPerps(uint256 amount);

    error NotPerps();
    error CapExceeded();
    error Utilisation();
    error Cooldown();
    error Insufficient();
    error ZeroAmount();

    constructor(address governor_, address guardian_, address usdg) Governed(governor_, guardian_) {
        asset = usdg;
    }

    modifier onlyPerps() {
        if (msg.sender != perps) revert NotPerps();
        _;
    }

    function setPerps(address p) external onlyGovernor {
        perps = p;
    }

    function setParams(uint256 cap, uint16 maxUtilBps, uint32 cooldown) external onlyGovernor {
        _bound(maxUtilBps, 1000, 9500);
        _bound(cooldown, 1 hours, 7 days);
        depositCap = cap;
        maxUtilisationBps = maxUtilBps;
        cooldownSec = cooldown;
    }

    // ------------------------------------------------------------------ ERC-20 (shares)
    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) allowance[from][msg.sender] = a - amount;
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) internal {
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }

    // ------------------------------------------------------------------ 4626-ish views
    function totalAssets() public view returns (uint256) {
        return IERC20(asset).balanceOf(address(this));
    }

    function freeAssets() public view returns (uint256) {
        uint256 a = totalAssets();
        return a > totalReserved ? a - totalReserved : 0;
    }

    function convertToShares(uint256 assets) public view returns (uint256) {
        return assets.mulDiv(totalSupply + VIRTUAL_SHARES, totalAssets() + VIRTUAL_ASSETS);
    }

    function convertToAssets(uint256 shares) public view returns (uint256) {
        return shares.mulDiv(totalAssets() + VIRTUAL_ASSETS, totalSupply + VIRTUAL_SHARES);
    }

    // ------------------------------------------------------------------ LP flows
    function deposit(uint256 assets, address receiver) external returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        if (totalAssets() + assets > depositCap) revert CapExceeded();
        shares = convertToShares(assets);
        if (shares == 0) revert ZeroAmount();
        asset.safeTransferFrom(msg.sender, address(this), assets);
        totalSupply += shares;
        balanceOf[receiver] += shares;
        emit Transfer(address(0), receiver, shares);
        emit Deposit(msg.sender, receiver, assets, shares);
    }

    function requestRedeem(uint256 shares) external {
        if (shares == 0) revert ZeroAmount();
        _move(msg.sender, address(this), shares);
        Request storage r = requests[msg.sender];
        r.shares += shares;
        r.readyAt = uint64(block.timestamp + cooldownSec);
        totalPendingShares += shares;
        emit RedeemRequested(msg.sender, r.shares, r.readyAt);
    }

    /// @notice Claim after cooldown at the NAV of claim time, limited to unreserved assets.
    function claim(address receiver) external returns (uint256 assets) {
        Request memory r = requests[msg.sender];
        if (r.shares == 0) revert ZeroAmount();
        if (block.timestamp < r.readyAt) revert Cooldown();
        assets = convertToAssets(r.shares);
        if (assets > freeAssets()) revert Insufficient();
        delete requests[msg.sender];
        totalPendingShares -= r.shares;
        balanceOf[address(this)] -= r.shares;
        totalSupply -= r.shares;
        emit Transfer(address(this), address(0), r.shares);
        asset.safeTransfer(receiver, assets);
        emit Withdraw(msg.sender, receiver, assets, r.shares);
    }

    // ------------------------------------------------------------------ perps hooks
    function reserve(uint256 amount) external onlyPerps {
        uint256 next = totalReserved + amount;
        if (next * 10_000 > totalAssets() * maxUtilisationBps) revert Utilisation();
        totalReserved = next;
        emit Reserved(amount, next);
    }

    function release(uint256 amount) external onlyPerps {
        totalReserved = amount > totalReserved ? 0 : totalReserved - amount;
        emit Released(amount, totalReserved);
    }

    /// @notice Pay trader profits to perps (perps forwards to the trader's own account only).
    function payPerps(uint256 amount) external onlyPerps {
        asset.safeTransfer(perps, amount);
        emit PaidPerps(amount);
    }
}
