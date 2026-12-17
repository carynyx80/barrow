const str = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim().length > 0 ? v.trim() : undefined;
};
const num = (k: string, d: number) => {
  const v = Number(str(k));
  return Number.isFinite(v) && str(k) !== undefined ? v : d;
};
export const env = {
  port: num("PORT", 8080),
  host: str("HOST") ?? "0.0.0.0",
  logLevel: str("LOG_LEVEL") ?? "info",
  databaseUrl: str("DATABASE_URL"),
  rpcPrimary: str("RPC_URL_PRIMARY") ?? "https://rpc.mainnet.chain.robinhood.com",
  rpcSecondary: str("RPC_URL_SECONDARY"),
  confirmations: num("INDEXER_CONFIRMATIONS", 2),
  startBlock: str("INDEXER_START_BLOCK"),
  batchBlocks: num("INDEXER_BATCH_BLOCKS", 2_000),
  pollMs: num("INDEXER_POLL_MS", 4_000),
  oraclePollMs: num("ORACLE_POLL_MS", 60_000),
  deploymentsRecheckMs: num("DEPLOYMENTS_RECHECK_MS", 300_000),
};
