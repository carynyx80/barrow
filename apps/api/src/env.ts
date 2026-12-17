import { randomBytes } from "node:crypto";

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
};

export const allowedOrigins = (): string[] => {
  const list = (env.webOrigin ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  if (!env.isProd) list.push("http://localhost:3000", "http://127.0.0.1:3000");
  return list;
};

export const providerKey = (name: string) => str(`${name.toUpperCase()}_API_KEY`);
export const providerModel = (name: string) => str(`${name.toUpperCase()}_MODEL`);
export const providerBaseUrl = (name: string) => str(`${name.toUpperCase()}_BASE_URL`);
