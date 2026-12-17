const str = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim().length > 0 ? v.trim() : undefined;
};
export const env = {
  port: Number(str("PORT") ?? 8080),
  host: str("HOST") ?? "0.0.0.0",
  logLevel: str("LOG_LEVEL") ?? "info",
  databaseUrl: str("DATABASE_URL"),
  livekitUrl: str("LIVEKIT_URL"),
  livekitKey: str("LIVEKIT_API_KEY"),
  livekitSecret: str("LIVEKIT_API_SECRET"),
  /** Same secret the api signs its `sq_session` cookie with; lets this service recognise signed-in wallets. */
  sessionSecret: str("SESSION_SECRET"),
  /** Spec §0.10: going live stays off until legal sign-off. */
  streamsEnabled: str("STREAMS_ENABLED") === "true",
  tokenTtlSec: Number(str("LIVEKIT_TOKEN_TTL_SEC") ?? 3600),
  webOrigin: str("WEB_ORIGIN"),
};
export const livekitConfigured = () => !!(env.livekitUrl && env.livekitKey && env.livekitSecret);
