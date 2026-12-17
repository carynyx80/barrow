// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {ISquawkAccountFactory, ISquawkAccountOwner} from "../interfaces/ISquawk.sol";

/// @title SquawkCalls — on-chain call registry + Copy/Fade window (spec §8.1–8.3).
/// @notice Calls are posted only by Squawk accounts (made by the factory), atomically after their own trade.
contract SquawkCalls is Governed {
    uint8 public constant VENUE_SPOT = 0;
    uint8 public constant VENUE_PERP = 1;

    uint8 public constant SIDE_LONG = 0;
    uint8 public constant SIDE_SHORT = 1;
    uint8 public constant SIDE_BUY = 2;
    uint8 public constant SIDE_SELL = 3;

    struct Call {
        bytes32 id;
        address callerAccount;
        bytes32 gangId;
        uint8 venue;
        bytes32 market; // marketId or poolPathHash
        uint8 side;
        uint256 callerSizeUsd;
        uint256 callerFill;
        uint256 indexAtPost;
        uint8 leverage;
        uint64 postedAt;
        uint64 windowEnds;
        uint32 copies;
        uint32 fades;
    }

    struct PostParams {
        bytes32 gangId;
        uint8 venue;
        bytes32 market;
        uint8 side;
        uint256 sizeUsd;
        uint256 fill;
        uint256 indexAtPost;
        uint8 leverage;
        uint256 positionId; // perps position backing a PERP call (0 for spot)
    }

    ISquawkAccountFactory public immutable factory;
    address public perps;

    uint32 public copyWindowSec = 180;
    uint256 public minCopyUsd = 10e18;
    uint32 public maxCallsPerHour = 12;
    uint32 public callerMinHoldSec = 600;

    mapping(bytes32 => Call) internal _calls;
    mapping(bytes32 => bool) public callerExitedEarly;
    mapping(bytes32 => mapping(address => bool)) public hasCopied;
    mapping(bytes32 => address) public gangOwner;
    mapping(uint256 => bytes32) public callOfPosition;
    mapping(address => uint256) public nonces;
    mapping(address => uint256) public hourOf;
    mapping(address => uint32) public callsInHour;

    event CallPosted(
        bytes32 indexed id,
        address indexed callerAccount,
        bytes32 indexed gangId,
        uint8 venue,
        bytes32 market,
        uint8 side,
        uint256 sizeUsd,
        uint256 fill,
        uint256 indexAtPost,
        uint8 leverage,
        uint64 windowEnds
    );
    event Copied(bytes32 indexed id, address indexed account, bool isFade, uint256 sizeUsd);
    event CallerExitedEarly(bytes32 indexed id);
    event GangCreated(bytes32 indexed gangId, address indexed owner);
    event GangOwnerTransferred(bytes32 indexed gangId, address indexed owner);
    event CallParams(uint32 copyWindowSec, uint256 minCopyUsd, uint32 maxCallsPerHour, uint32 callerMinHoldSec);

    error NotAccount();
    error NotPerps();
    error UnknownCall();
    error WindowClosed();
    error BelowMinCopy();
    error SelfCopy();
    error RateLimited();
    error BadCall();
    error GangTaken();

    constructor(address governor_, address guardian_, ISquawkAccountFactory factory_) Governed(governor_, guardian_) {
        factory = factory_;
    }

    modifier onlyAccount() {
        if (!factory.isAccount(msg.sender)) revert NotAccount();
        _;
    }

    // ------------------------------------------------------------------ admin
    function setPerps(address perps_) external onlyGovernor {
        perps = perps_;
    }

    function setParams(uint32 window, uint256 minCopyUsdWhole, uint32 maxPerHour, uint32 minHold)
        external
        onlyGovernor
    {
        _bound(window, 60, 600);
        _bound(minCopyUsdWhole, 1, 100);
        _bound(maxPerHour, 1, 60);
        _bound(minHold, 0, 3600);
        copyWindowSec = window; // applies to new calls only — windows are never extended retroactively
        minCopyUsd = minCopyUsdWhole * 1e18;
        maxCallsPerHour = maxPerHour;
        callerMinHoldSec = minHold;
        emit CallParams(window, minCopyUsd, maxPerHour, minHold);
    }

    // ------------------------------------------------------------------ gangs
    function createGang(bytes32 gangId) external {
        if (gangId == bytes32(0) || gangOwner[gangId] != address(0)) revert GangTaken();
        gangOwner[gangId] = msg.sender;
        emit GangCreated(gangId, msg.sender);
    }

    function transferGang(bytes32 gangId, address to) external {
        if (gangOwner[gangId] != msg.sender || to == address(0)) revert GangTaken();
        gangOwner[gangId] = to;
        emit GangOwnerTransferred(gangId, to);
    }

    // ------------------------------------------------------------------ calls
    function post(PostParams calldata p) external onlyAccount returns (bytes32 id) {
        if (p.venue > VENUE_PERP || p.side > SIDE_SELL || p.sizeUsd == 0) revert BadCall();
        uint256 hour = block.timestamp / 3600;
        if (hourOf[msg.sender] != hour) {
            hourOf[msg.sender] = hour;
            callsInHour[msg.sender] = 0;
        }
        if (++callsInHour[msg.sender] > maxCallsPerHour) revert RateLimited();

        uint256 n = nonces[msg.sender]++;
        id = keccak256(abi.encode(block.chainid, msg.sender, n));
        uint64 ends = uint64(block.timestamp) + copyWindowSec;
        _calls[id] = Call({
            id: id,
            callerAccount: msg.sender,
            gangId: p.gangId,
            venue: p.venue,
            market: p.market,
            side: p.side,
            callerSizeUsd: p.sizeUsd,
            callerFill: p.fill,
            indexAtPost: p.indexAtPost,
            leverage: p.leverage,
            postedAt: uint64(block.timestamp),
            windowEnds: ends,
            copies: 0,
            fades: 0
        });
        if (p.venue == VENUE_PERP && p.positionId != 0) callOfPosition[p.positionId] = id;
        emit CallPosted(
            id, msg.sender, p.gangId, p.venue, p.market, p.side, p.sizeUsd, p.fill, p.indexAtPost, p.leverage, ends
        );
    }

    /// @notice Register a copy/fade by the calling account; enforces window, minimum size and self-copy block.
    function registerCopy(bytes32 id, bool isFade, uint256 sizeUsd) external onlyAccount returns (Call memory c) {
        Call storage s = _calls[id];
        if (s.callerAccount == address(0)) revert UnknownCall();
        if (block.timestamp > s.windowEnds) revert WindowClosed();
        if (sizeUsd < minCopyUsd) revert BelowMinCopy();
        address callerAcct = s.callerAccount;
        if (msg.sender == callerAcct) revert SelfCopy();
        if (ISquawkAccountOwner(msg.sender).owner() == ISquawkAccountOwner(callerAcct).owner()) revert SelfCopy();
        if (isFade) ++s.fades;
        else ++s.copies;
        hasCopied[id][msg.sender] = true;
        emit Copied(id, msg.sender, isFade, sizeUsd);
        c = s;
    }

    /// @notice Perps reports a reduce/close; a caller exiting within `callerMinHoldSec` forfeits payouts (§8.3.2).
    function notifyPositionReduced(uint256 positionId) external {
        if (msg.sender != perps) revert NotPerps();
        bytes32 id = callOfPosition[positionId];
        if (id == bytes32(0) || callerExitedEarly[id]) return;
        if (block.timestamp < _calls[id].postedAt + callerMinHoldSec) {
            callerExitedEarly[id] = true;
            emit CallerExitedEarly(id);
        }
    }

    // ------------------------------------------------------------------ views
    function getCall(bytes32 id) external view returns (Call memory) {
        return _calls[id];
    }

    function callerAccountOf(bytes32 id) external view returns (address) {
        return _calls[id].callerAccount;
    }

    function gangOwnerOfCall(bytes32 id) external view returns (address) {
        return gangOwner[_calls[id].gangId];
    }

    function isLive(bytes32 id) external view returns (bool) {
        Call storage s = _calls[id];
        return s.callerAccount != address(0) && block.timestamp <= s.windowEnds;
    }
}
