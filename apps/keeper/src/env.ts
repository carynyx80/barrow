const str = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim().length > 0 ? v.trim() : undefined;
};
const num = (k: string, d: number) => (str(k) !== undefined && Number.isFinite(Number(str(k))) ? Number(str(k)) : d);

export const env = {
  port: num("PORT", 8080),
  host: str("HOST") ?? "0.0.0.0",
  logLevel: str("LOG_LEVEL") ?? "info",
  databaseUrl: str("DATABASE_URL"),
  rpcPrimary: str("RPC_URL_PRIMARY") ?? "https://rpc.mainnet.chain.robinhood.com",
  rpcSecondary: str("RPC_URL_SECONDARY"),
  beatMs: num("KEEPER_BEAT_MS", 60_000),
  fundingMs: num("KEEPER_FUNDING_MS", 600_000),
  liqScanMs: num("KEEPER_LIQ_SCAN_MS", 5_000),
  stateMs: num("KEEPER_STATE_MS", 60_000),
  minBalanceWei: BigInt(Math.round(num("KEEPER_MIN_BALANCE_ETH", 0.005) * 1e6)) * 10n ** 12n,
};

/** Read the key by name only when needed; never log or return it. */
export function keeperKey(): `0x${string}` | null {
  const k = str("KEEPER_PRIVATE_KEY");
  if (!k) return null;
  const hex = (k.startsWith("0x") ? k : `0x${k}`) as `0x${string}`;
  return /^0x[0-9a-fA-F]{64}$/.test(hex) ? hex : null;
}
export const keeperKeyPresentButInvalid = () => !!str("KEEPER_PRIVATE_KEY") && keeperKey() === null;
