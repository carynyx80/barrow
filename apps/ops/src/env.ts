const str = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim().length > 0 ? v.trim() : undefined;
};
const num = (k: string, d: number) => (str(k) !== undefined && Number.isFinite(Number(str(k))) ? Number(str(k)) : d);
const list = (k: string) => (str(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export const env = {
  databaseUrl: str("DATABASE_URL"),
  // S3-compatible bucket (Railway bucket references: ${{squawk-backups.ENDPOINT}} etc.)
  s3: {
    endpoint: str("BUCKET_ENDPOINT"),
    bucket: str("BUCKET_NAME"),
    region: str("BUCKET_REGION") ?? "auto",
    accessKeyId: str("BUCKET_ACCESS_KEY_ID"),
    secretAccessKey: str("BUCKET_SECRET_ACCESS_KEY"),
    pathStyle: (str("BUCKET_URL_STYLE") ?? "").toLowerCase() === "path",
  },
  backupPrefix: str("BACKUP_PREFIX") ?? "postgres/",
  retainDays: num("BACKUP_RETAIN_DAYS", 14),
  keepMin: num("BACKUP_KEEP_MIN", 3),
  // health
  rpcPrimary: str("RPC_URL_PRIMARY") ?? "https://rpc.mainnet.chain.robinhood.com",
  rpcSecondary: str("RPC_URL_SECONDARY") ?? "https://robinhood.drpc.org",
  /** "name=https://host/path" comma-separated */
  endpoints: list("HEALTH_ENDPOINTS"),
  depositMaxStaleMin: num("HEALTH_DEPOSIT_MAX_STALE_MIN", 10),
  depositMaxLagBlocks: BigInt(num("HEALTH_DEPOSIT_MAX_LAG_BLOCKS", 20_000)),
  backupMaxAgeH: num("HEALTH_BACKUP_MAX_AGE_H", 26),
  minGasEth: num("HEALTH_MIN_GAS_ETH", 0.002),
  withdrawalMaxQueuedH: num("HEALTH_WITHDRAWAL_MAX_QUEUED_H", 24),
  depositMaxPendingMin: num("HEALTH_DEPOSIT_MAX_PENDING_MIN", 60),
  realertMin: num("HEALTH_REALERT_MIN", 60),
  alertWebhook: str("ALERT_WEBHOOK_URL"),
  companyWallet: str("COMPANY_WALLET"),
  payoutMinGasEth: num("HEALTH_PAYOUT_MIN_GAS_ETH", 0.0005),
  payoutMaxSendingMin: num("HEALTH_PAYOUT_MAX_SENDING_MIN", 15),
};

export function log(level: "info" | "warn" | "error", msg: string, extra: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg, ...extra });
  if (level === "error") console.error(line);
  else console.log(line);
}
