export * from "./schemas";
export * from "./deployments";
export * from "./chain";
export * from "./markets";
export * from "./quote";
export * from "./register";
export const SERVER_INFO = { name: "barrow", version: "0.1.0" } as const;
export const SERVER_INSTRUCTIONS =
  "Barrow: social trading floor on Robinhood Chain (chain 4663). Read tools return live Chainlink index data. " +
  "Barrow runs an off-chain custodial engine: balances and positions live on Barrow's USDG ledger. Write tools need the user's trade-only API key " +
  "(Authorization: Bearer brw_...) and are limited server-side by that key's scope. " +
  "No tool can withdraw, transfer, grant keys or post chat. Not advice.";
