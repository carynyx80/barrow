import pino from "pino";
import { env } from "./env";
export const logger = pino({
  level: env.logLevel,
  redact: { paths: ["req.headers.cookie", "req.headers.authorization", "headers.authorization", "*.apiKey", "*.secret"], censor: "[redacted]" },
});
