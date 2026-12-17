export * from "./schemas";
export * from "./deployments";
export * from "./chain";
export * from "./markets";
export * from "./quote";
export * from "./register";
export const SERVER_INFO = { name: "squawk", version: "0.1.0" } as const;
export const SERVER_INSTRUCTIONS =
  "Squawk: social trading floor on Robinhood Chain (chain 4663). Read tools return live Chainlink index data. " +
  "Write tools are disabled until Squawk contracts and trade-only session keys are deployed; they never place fake orders. " +
  "No tool can withdraw, transfer, grant keys or post chat. Not advice.";
