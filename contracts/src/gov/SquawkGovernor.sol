// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title SquawkGovernor — governor-lite: owner (a Safe multisig, V26) + timelock (spec §10.5).
/// @notice Every governed Squawk contract names this contract as `governor`. The owner queues calls; they
/// execute after `delay` (default 48 h, timestamp clock). Bounds on every parameter live in the target
/// contracts, so even an executed call cannot set an out-of-bounds value, move user balances or set a price.
contract SquawkGovernor {
    uint256 public constant MIN_DELAY = 24 hours;
    uint256 public constant MAX_DELAY = 14 days;
    uint256 public constant GRACE = 14 days;

    address public owner;
    uint256 public delay;
    mapping(bytes32 => uint256) public eta; // op id => executable-at (0 = not queued)

    event Queued(bytes32 indexed id, address indexed target, bytes data, uint256 eta);
    event Executed(bytes32 indexed id, address indexed target, bytes data);
    event Cancelled(bytes32 indexed id);
    event OwnerChanged(address indexed owner);
    event DelayChanged(uint256 delay);

    error NotOwner();
    error NotSelf();
    error NotQueued();
    error NotReady();
    error Stale();
    error BadDelay();
    error CallFailed(bytes reason);

    constructor(address owner_, uint256 delay_) {
        if (owner_ == address(0) || delay_ < MIN_DELAY || delay_ > MAX_DELAY) revert BadDelay();
        owner = owner_;
        delay = delay_;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    function opId(address target, bytes calldata data, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(target, data, salt));
    }

    function queue(address target, bytes calldata data, bytes32 salt) external onlyOwner returns (bytes32 id) {
        id = opId(target, data, salt);
        uint256 t = block.timestamp + delay;
        eta[id] = t;
        emit Queued(id, target, data, t);
    }

    function cancel(bytes32 id) external onlyOwner {
        delete eta[id];
        emit Cancelled(id);
    }

    function execute(address target, bytes calldata data, bytes32 salt) external onlyOwner returns (bytes memory) {
        bytes32 id = opId(target, data, salt);
        uint256 t = eta[id];
        if (t == 0) revert NotQueued();
        if (block.timestamp < t) revert NotReady();
        if (block.timestamp > t + GRACE) revert Stale();
        delete eta[id];
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) revert CallFailed(ret);
        emit Executed(id, target, data);
        return ret;
    }

    /// @notice Only through the timelock itself.
    function setOwner(address next) external {
        if (msg.sender != address(this)) revert NotSelf();
        if (next == address(0)) revert NotOwner();
        owner = next;
        emit OwnerChanged(next);
    }

    function setDelay(uint256 d) external {
        if (msg.sender != address(this)) revert NotSelf();
        if (d < MIN_DELAY || d > MAX_DELAY) revert BadDelay();
        delay = d;
        emit DelayChanged(d);
    }
}
