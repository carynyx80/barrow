const str = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim().length > 0 ? v.trim() : undefined;
};
export const env = {
  port: Number(str("PORT") ?? 8080),
  host: str("HOST") ?? "0.0.0.0",
  logLevel: str("LOG_LEVEL") ?? "info",
  apiUrl: str("API_URL") ?? "https://api-production-4f5a1fdd.up.railway.app",
  rpcPrimary: str("RPC_URL_PRIMARY") ?? "https://rpc.mainnet.chain.robinhood.com",
  rpcSecondary: str("RPC_URL_SECONDARY"),
  rateLimitPerMin: Number(str("MCP_RATE_LIMIT_PER_MIN") ?? 60),
};
