// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Chainlink AggregatorV3Interface subset used by SquawkOracle.
interface IAggregatorV3 {
    function decimals() external view returns (uint8);
    function description() external view returns (string memory);
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}

/// @notice Robinhood stock token oracle-pause flag ([VERIFY] V12: exact selector on 4663).
interface IStockToken {
    function oraclePaused() external view returns (bool);
}
