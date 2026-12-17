// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";

/// @title SequencerHeartbeat — sequencer-outage guard for 4663 (no uptime feed, V11).
/// @notice `beat()` is permissionless (the keeper calls it every 60 s; Squawk contracts poke it on every
/// risk action). A gap `now - lastBeat > gapSec` marks a resume; for `graceSec` after a resume no new risk
/// and no liquidations are allowed (closes always are). Conservative: a long quiet period without the keeper
/// also triggers a grace window.
contract SequencerHeartbeat is Governed {
    uint64 public lastBeat;
    uint64 public resumedAt;
    uint32 public gapSec = 180;
    uint32 public graceSec = 3600;

    event Beat(uint256 at);
    event Resumed(uint256 at, uint256 gap);
    event HeartbeatParams(uint32 gapSec, uint32 graceSec);

    constructor(address governor_, address guardian_) Governed(governor_, guardian_) {
        lastBeat = uint64(block.timestamp);
    }

    function beat() public {
        uint256 last = lastBeat;
        if (last == block.timestamp) return;
        if (block.timestamp - last > gapSec) {
            resumedAt = uint64(block.timestamp);
            emit Resumed(block.timestamp, block.timestamp - last);
        }
        lastBeat = uint64(block.timestamp);
        emit Beat(block.timestamp);
    }

    function inGrace() public view returns (bool) {
        uint256 r = resumedAt;
        return r != 0 && block.timestamp < r + graceSec;
    }

    /// @notice New risk / liquidations allowed (after poking `beat()` in the same tx).
    function riskAllowed() external view returns (bool) {
        return !inGrace() && block.timestamp - lastBeat <= gapSec;
    }

    function setParams(uint32 gapSec_, uint32 graceSec_) external onlyGovernor {
        _bound(gapSec_, 60, 900);
        _bound(graceSec_, 600, 4 hours);
        gapSec = gapSec_;
        graceSec = graceSec_;
        emit HeartbeatParams(gapSec_, graceSec_);
    }
}
