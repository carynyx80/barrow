import pino from "pino";
import { env } from "./env";
export const logger = pino({ level: env.logLevel, redact: { paths: ["*.password", "*.secret", "*.privateKey"], censor: "[redacted]" } });
