import pino from "pino";
import { env } from "./env";

export const logger = pino({
  level: env.logLevel,
  redact: {
    paths: [
      "req.headers.cookie", "req.headers.authorization", "headers.cookie", "headers.authorization",
      "*.apiKey", "*.api_key", "*.secret", "*.signature", "*.password",
    ],
    censor: "[redacted]",
  },
});
