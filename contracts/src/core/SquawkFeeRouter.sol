// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {IERC20} from "../interfaces/IERC20.sol";
import {SafeTransfer} from "../lib/SafeTransfer.sol";
import {ISquawkCallsView} from "../interfaces/ISquawk.sol";

/// @title SquawkFeeRouter — fee buckets PERP / SPOT / COPY with bps splits (spec §10.2).
/// @notice Conservation: for every token, balanceOf(this) ≥ liabilities[token] = Σ owed + Σ escrow + Σ pending caller.
/// Fees are pushed in by authorised notifiers (perps, router, hook) then `credit`ed. Payouts are pull/push to the
/// fixed recipient only — no function sends funds anywhere else.
contract SquawkFeeRouter is Governed {
    using SafeTransfer for address;

    uint8 public constant PERP = 0;
    uint8 public constant SPOT = 1;
    uint8 public constant COPY = 2;

    // slots
    uint8 public constant CALLER = 0;
    uint8 public constant GANG = 1;
    uint8 public constant LP = 2;
    uint8 public constant INSURANCE = 3;
    uint8 public constant BUYBACK = 4;
    uint8 public constant STAKERS = 5;
    uint8 public constant TREASURY = 6;
    uint256 internal constant NSLOTS = 7;
    uint256 internal constant BPS = 10_000;

    struct PendingCaller {
        uint128 amount;
        uint64 unlockAt;
    }

    ISquawkCallsView public calls;
    address public lpVault;
    address public insurance;
    address public treasury;
    address public buyback; // 0 until $SQUAWK is set → escrow
    address public stakers; // 0 until $SQUAWK is set → escrow

    uint16[7][3] internal _splits;
    uint16[7][3] internal _pendingSplits;
    uint64 public pendingSplitsFrom; // 0 = none
    uint32 public epochSec = 7 days;
    uint32 public callerPayoutDelay = 24 hours;
    bool public fadePaysCaller = true;

    mapping(address => bool) public notifier;
    mapping(address => mapping(address => uint256)) public owed; // recipient => token => amount
    mapping(uint8 => mapping(address => uint256)) public escrow; // slot (BUYBACK/STAKERS) => token => amount
    mapping(bytes32 => mapping(address => PendingCaller)) public pendingCaller; // callId => token
    mapping(bytes32 => bool) public voided;
    mapping(address => uint256) public liabilities;

    event Credited(uint8 indexed bucket, address indexed token, uint256 amount, bytes32 indexed callId, bool isFade);
    event SlotCredited(uint8 indexed slot, address indexed recipient, address indexed token, uint256 amount);
    event CallerPending(bytes32 indexed callId, address indexed token, uint256 amount, uint64 unlockAt);
    event CallerReleased(bytes32 indexed callId, address indexed to, address indexed token, uint256 amount);
    event CallerForfeited(bytes32 indexed callId, address indexed token, uint256 amount, bool voided);
    event CallerVoided(bytes32 indexed callId);
    event Claimed(address indexed recipient, address indexed token, uint256 amount);
    event SplitsQueued(uint8 indexed bucket, uint16[7] splits, uint64 effectiveFrom);
    event EscrowReleased(uint8 indexed slot, address indexed to, address indexed token, uint256 amount);

    error NotNotifier();
    error Underfunded();
    error BadSplits();
    error NotUnlocked();
    error AlreadySet();

    constructor(
        address governor_,
        address guardian_,
        ISquawkCallsView calls_,
        address lpVault_,
        address insurance_,
        address treasury_
    ) Governed(governor_, guardian_) {
        if (treasury_ == address(0) || lpVault_ == address(0) || insurance_ == address(0)) revert ZeroAddress();
        calls = calls_;
        lpVault = lpVault_;
        insurance = insurance_;
        treasury = treasury_;
        // [DEFAULT] §10.2: CALLER, GANG, LP, INSURANCE, BUYBACK, STAKERS, TREASURY
        _splits[PERP] = [uint16(0), 0, 5500, 1000, 1500, 1000, 1000];
        _splits[SPOT] = [uint16(0), 0, 0, 0, 4000, 3000, 3000];
        _splits[COPY] = [uint16(4500), 1000, 0, 500, 1500, 1000, 1500];
    }

    // ------------------------------------------------------------------ admin
    function setNotifier(address who, bool ok) external onlyGovernor {
        notifier[who] = ok;
    }

    function setCalls(ISquawkCallsView calls_) external onlyGovernor {
        if (address(calls) != address(0)) revert AlreadySet();
        calls = calls_;
    }

    /// @notice Queue a new split for `bucket`; it takes effect at the next epoch boundary (frozen per epoch).
    function queueSplits(uint8 bucket, uint16[7] calldata s) external onlyGovernor {
        uint256 sum;
        for (uint256 i; i < NSLOTS; ++i) {
            sum += s[i];
            if (s[i] > 7000) revert BadSplits();
        }
        if (sum != BPS) revert BadSplits();
        if (bucket != COPY && (s[CALLER] != 0 || s[GANG] != 0)) revert BadSplits();
        if (bucket == COPY && (s[CALLER] < 2000 || s[CALLER] > 6000)) revert BadSplits();
        if (bucket == PERP && s[LP] < 3000) revert BadSplits();
        _applyPending();
        _pendingSplits = _splits;
        _pendingSplits[bucket] = s;
        uint64 from = uint64((block.timestamp / epochSec + 1) * epochSec);
        pendingSplitsFrom = from;
        emit SplitsQueued(bucket, s, from);
    }

    function setCallerPayoutDelay(uint32 d) external onlyGovernor {
        _bound(d, 1 hours, 7 days);
        callerPayoutDelay = d;
    }

    function setFadePaysCaller(bool v) external onlyGovernor {
        fadePaysCaller = v;
    }

    /// @notice Set buyback/stakers sinks once $SQUAWK exists; accrued escrow becomes theirs.
    function setBuyback(address a) external onlyGovernor {
        if (a == address(0)) revert ZeroAddress();
        buyback = a;
    }

    function setStakers(address a) external onlyGovernor {
        if (a == address(0)) revert ZeroAddress();
        stakers = a;
    }

    function releaseEscrow(uint8 slot, address token) external {
        address to = slot == BUYBACK ? buyback : slot == STAKERS ? stakers : address(0);
        if (to == address(0)) revert ZeroAddress();
        uint256 amt = escrow[slot][token];
        escrow[slot][token] = 0;
        owed[to][token] += amt;
        emit EscrowReleased(slot, to, token, amt);
    }

    // ------------------------------------------------------------------ views
    function splits(uint8 bucket) public view returns (uint16[7] memory) {
        if (pendingSplitsFrom != 0 && block.timestamp >= pendingSplitsFrom) return _pendingSplits[bucket];
        return _splits[bucket];
    }

    // ------------------------------------------------------------------ credit
    /// @notice Account for `amount` of `token` already transferred to this contract.
    function credit(uint8 bucket, address token, uint256 amount, bytes32 callId, bool isFade) external {
        if (!notifier[msg.sender]) revert NotNotifier();
        if (IERC20(token).balanceOf(address(this)) < liabilities[token] + amount) revert Underfunded();
        if (amount == 0) return;
        _applyPending();
        liabilities[token] += amount;
        uint16[7] memory s = _splits[bucket];
        uint256 distributed;
        for (uint256 i = 0; i < NSLOTS - 1; ++i) {
            if (s[i] == 0) continue;
            uint256 part = amount * s[i] / BPS; // floor; remainder → treasury
            distributed += part;
            _creditSlot(uint8(i), token, part, callId, isFade);
        }
        _creditSlot(TREASURY, token, amount - distributed, callId, isFade);
        emit Credited(bucket, token, amount, callId, isFade);
    }

    function _creditSlot(uint8 slot, address token, uint256 part, bytes32 callId, bool isFade) internal {
        if (part == 0) return;
        address to;
        if (slot == CALLER) {
            if (callId != bytes32(0) && (!isFade || fadePaysCaller) && address(calls) != address(0)) {
                PendingCaller storage pc = pendingCaller[callId][token];
                pc.amount += uint128(part);
                pc.unlockAt = uint64(block.timestamp + callerPayoutDelay);
                emit CallerPending(callId, token, part, pc.unlockAt);
                return;
            }
            to = treasury;
        } else if (slot == GANG) {
            to = (callId != bytes32(0) && address(calls) != address(0)) ? calls.gangOwnerOfCall(callId) : address(0);
            if (to == address(0)) to = treasury;
        } else if (slot == LP) {
            to = lpVault;
        } else if (slot == INSURANCE) {
            to = insurance;
        } else if (slot == BUYBACK || slot == STAKERS) {
            to = slot == BUYBACK ? buyback : stakers;
            if (to == address(0)) {
                escrow[slot][token] += part;
                emit SlotCredited(slot, address(0), token, part);
                return;
            }
        } else {
            to = treasury;
        }
        owed[to][token] += part;
        emit SlotCredited(slot, to, token, part);
    }

    function _applyPending() internal {
        uint64 from = pendingSplitsFrom;
        if (from != 0 && block.timestamp >= from) {
            _splits = _pendingSplits;
            pendingSplitsFrom = 0;
        }
    }

    // ------------------------------------------------------------------ payouts
    /// @notice Push `recipient`'s accrued fees to `recipient` (only ever to the recipient).
    function claim(address recipient, address token) external returns (uint256 amt) {
        amt = owed[recipient][token];
        if (amt == 0) return 0;
        owed[recipient][token] = 0;
        liabilities[token] -= amt;
        token.safeTransfer(recipient, amt);
        emit Claimed(recipient, token, amt);
    }

    /// @notice After `callerPayoutDelay`, pay the caller's account — or forfeit to treasury if the caller exited
    /// early (§8.3.2) or the guardian voided the payout (§8.3.1).
    function releaseCaller(bytes32 callId, address token) external {
        PendingCaller memory pc = pendingCaller[callId][token];
        if (pc.amount == 0) return;
        if (block.timestamp < pc.unlockAt) revert NotUnlocked();
        delete pendingCaller[callId][token];
        bool v = voided[callId];
        if (v || calls.callerExitedEarly(callId)) {
            owed[treasury][token] += pc.amount;
            emit CallerForfeited(callId, token, pc.amount, v);
            return;
        }
        address to = calls.callerAccountOf(callId);
        liabilities[token] -= pc.amount;
        token.safeTransfer(to, pc.amount);
        emit CallerReleased(callId, to, token, pc.amount);
    }

    /// @notice Guardian: void caller payouts for a flagged call (returns fees to treasury; never user funds).
    function voidCaller(bytes32 callId) external onlyGuardianOrGovernor {
        voided[callId] = true;
        emit CallerVoided(callId);
    }
}
