// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IAggregatorV3, IStockToken} from "../interfaces/IChainlink.sol";

/// @title SquawkOracle — guarded Chainlink reads (spec §7.4). No admin price, no manual feed, ever.
/// @notice Returns prices as USD × 1e18 per 1 base unit (8-decimal answer × 1e10).
contract SquawkOracle {
    error OracleNonPositive(address feed, int256 answer);
    error OracleFutureUpdate(address feed, uint256 updatedAt);
    error OracleStale(address feed, uint256 age, uint256 maxAge);
    error OracleIncompleteRound(address feed);
    error OracleNeverUpdated(address feed);
    error StockOraclePaused(address stockToken);

    /// @notice Guarded read. `maxAge` = per-feed `maxAgeOpen` for new risk, `maxAgeClose` for closes/liquidations.
    function price(address feed, uint256 maxAge) public view returns (uint256 p18, uint256 updatedAt) {
        (uint80 roundId, int256 answer,, uint256 upd, uint80 answeredInRound) = IAggregatorV3(feed).latestRoundData();
        if (answer <= 0) revert OracleNonPositive(feed, answer);
        if (upd == 0) revert OracleNeverUpdated(feed);
        if (upd > block.timestamp) revert OracleFutureUpdate(feed, upd);
        if (answeredInRound != 0 && answeredInRound < roundId) revert OracleIncompleteRound(feed);
        uint256 age = block.timestamp - upd;
        if (age > maxAge) revert OracleStale(feed, age, maxAge);
        p18 = uint256(answer) * 1e10;
        updatedAt = upd;
    }

    /// @notice Equity/ETF markets: corporate action ⇒ close-only. Fails closed if the call reverts.
    function stockPaused(address stockToken) public view returns (bool) {
        if (stockToken == address(0)) return false;
        try IStockToken(stockToken).oraclePaused() returns (bool p) {
            return p;
        } catch {
            return true;
        }
    }

    function requireStockLive(address stockToken) external view {
        if (stockPaused(stockToken)) revert StockOraclePaused(stockToken);
    }
}
