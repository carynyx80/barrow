import { randomBytes } from "node:crypto";
import { companyWallet } from "@squawk/config";

const str = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim().length > 0 ? v.trim() : undefined;
};

const generatedSecret = !str("SESSION_SECRET");

export const env = {
  port: Number(str("PORT") ?? 8080),
  host: str("HOST") ?? "0.0.0.0",
  nodeEnv: str("NODE_ENV") ?? "development",
  isProd: (str("NODE_ENV") ?? "development") === "production",
  databaseUrl: str("DATABASE_URL"),
  rpcPrimary: str("RPC_URL_PRIMARY") ?? "https://rpc.mainnet.chain.robinhood.com",
  rpcSecondary: str("RPC_URL_SECONDARY"),
  webOrigin: str("WEB_ORIGIN"),
  siweDomain: str("SIWE_DOMAIN"),
  sessionSecret: str("SESSION_SECRET") ?? randomBytes(48).toString("hex"),
  generatedSecret,
  aiProviders: (str("AI_PROVIDERS") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  logLevel: str("LOG_LEVEL") ?? "info",
  pollIntervalMs: Number(str("ORACLE_POLL_MS") ?? 60_000),
  backfillHours: Number(str("ORACLE_BACKFILL_HOURS") ?? 48),
  // ── off-chain custodial engine ──
  companyWallet: (str("COMPANY_WALLET") ?? companyWallet).toLowerCase(),
  depositConfirmations: Number(str("DEPOSIT_CONFIRMATIONS") ?? 20),
  depositStartBlock: str("DEPOSIT_START_BLOCK") ? Number(str("DEPOSIT_START_BLOCK")) : null,
  depositBackfillBlocks: Number(str("DEPOSIT_BACKFILL_BLOCKS") ?? 36_000),
  depositPollMs: Number(str("DEPOSIT_POLL_MS") ?? 10_000),
  engineTickMs: Number(str("ENGINE_TICK_MS") ?? 15_000),
  /** Dev/test only: pretend the company wallet holds this much USDG. Ignored when NODE_ENV=production. */
  houseReservesOverrideUsdg: (str("NODE_ENV") ?? "development") === "production" ? undefined : str("HOUSE_RESERVES_OVERRIDE_USDG"),
  enginesEnabled: (str("ENGINE_DISABLED") ?? "") !== "1",
  /** Company-owned wallets. USDG they send to the company wallet is house capital, not a user deposit,
   *  and any Barrow balance they hold is moved to the house. Comma-separated addresses. */
  houseFunders: new Set(
    (str("HOUSE_FUNDING_ADDRESSES") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^0x[0-9a-f]{40}$/.test(s)),
  ),
};

export const allowedOrigins = (): string[] => {
  const list = (env.webOrigin ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  if (!env.isProd) list.push("http://localhost:3000", "http://127.0.0.1:3000");
  return list;
};

export const providerKey = (name: string) => str(`${name.toUpperCase()}_API_KEY`);
export const providerModel = (name: string) => str(`${name.toUpperCase()}_MODEL`);
export const providerBaseUrl = (name: string) => str(`${name.toUpperCase()}_BASE_URL`);
