export const robinhoodChain = {
  id: 4663,
  hexId: "0x1237",
  name: "Robinhood Chain",
  rpcPrimary: "https://rpc.mainnet.chain.robinhood.com",
  explorer: "https://robinhoodchain.blockscout.com",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
  l2GatewayRouter: "0x1E324B9316138CA9a73F960213621AD1aaf01B89",
  verifiedAt: { date: "2026-12-17", block: 140180703 },
} as const;

/** Company (house) wallet: receives deposits, pays withdrawals. Custodial off-chain mode. */
export const companyWallet = "0x54d6a3c2ced47946cd7659c9adc28e6239370d16" as const;
