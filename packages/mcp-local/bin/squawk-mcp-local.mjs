#!/usr/bin/env node
// Launches the TypeScript entry with tsx (workspace packages ship as source).
import { register } from "tsx/esm/api";
register();
await import("../src/index.ts");
