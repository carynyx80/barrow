// Runtime config: values are baked at build time (NEXT_PUBLIC_*), and the root layout
// also injects the server's current env into window.__BARROW__ so a Railway variable
// change works after a restart without a rebuild.
export interface RuntimeConfig {
  apiUrl: string;
  wsUrl: string;
  stage: number;
  wcProjectId: string;
  rpcUrl: string;
  explorer: string;
  mcpUrl: string;
  streamsUrl: string;
}

declare global {
  interface Window { __BARROW__?: Partial<RuntimeConfig> }
}

const strip = (u: string) => u.replace(/\/+$/, "");

export function serverRuntimeConfig(): RuntimeConfig {
  const env = process.env;
  // Bracket access keeps these from being inlined, so the server reads them at request time.
  const pick = (k: string, baked: string | undefined) => env[k] ?? baked ?? "";
  const apiUrl = strip(pick("NEXT_PUBLIC_API_URL", process.env.NEXT_PUBLIC_API_URL));
  let wsUrl = strip(pick("NEXT_PUBLIC_WS_URL", process.env.NEXT_PUBLIC_WS_URL));
  if (!wsUrl && apiUrl) wsUrl = apiUrl.replace(/^http/, "ws") + "/ws";
  const stage = Number(pick("NEXT_PUBLIC_STAGE", process.env.NEXT_PUBLIC_STAGE) || "1") || 1;
  return {
    apiUrl,
    wsUrl,
    stage,
    wcProjectId: pick("NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID", process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID),
    rpcUrl: pick("NEXT_PUBLIC_RPC_URL", process.env.NEXT_PUBLIC_RPC_URL) || "https://rpc.mainnet.chain.robinhood.com",
    explorer: strip(pick("NEXT_PUBLIC_EXPLORER_URL", process.env.NEXT_PUBLIC_EXPLORER_URL) || "https://robinhoodchain.blockscout.com"),
    mcpUrl: strip(pick("NEXT_PUBLIC_MCP_URL", process.env.NEXT_PUBLIC_MCP_URL)),
    streamsUrl: strip(pick("NEXT_PUBLIC_STREAMS_URL", process.env.NEXT_PUBLIC_STREAMS_URL)),
  };
}

let cached: RuntimeConfig | null = null;
export function runtime(): RuntimeConfig {
  if (typeof window === "undefined") return serverRuntimeConfig();
  if (cached) return cached;
  const w = window.__BARROW__ ?? {};
  const baked = {
    apiUrl: strip(process.env.NEXT_PUBLIC_API_URL ?? ""),
    wsUrl: strip(process.env.NEXT_PUBLIC_WS_URL ?? ""),
    stage: Number(process.env.NEXT_PUBLIC_STAGE ?? "1") || 1,
    wcProjectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "",
    rpcUrl: process.env.NEXT_PUBLIC_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com",
    explorer: strip(process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://robinhoodchain.blockscout.com"),
    mcpUrl: strip(process.env.NEXT_PUBLIC_MCP_URL ?? ""),
    streamsUrl: strip(process.env.NEXT_PUBLIC_STREAMS_URL ?? ""),
  };
  const merged: RuntimeConfig = {
    apiUrl: w.apiUrl || baked.apiUrl,
    wsUrl: w.wsUrl || baked.wsUrl,
    stage: w.stage || baked.stage,
    wcProjectId: w.wcProjectId || baked.wcProjectId,
    rpcUrl: w.rpcUrl || baked.rpcUrl,
    explorer: w.explorer || baked.explorer,
    mcpUrl: w.mcpUrl || baked.mcpUrl,
    streamsUrl: w.streamsUrl || baked.streamsUrl,
  };
  if (!merged.wsUrl && merged.apiUrl) merged.wsUrl = merged.apiUrl.replace(/^http/, "ws") + "/ws";
  cached = merged;
  return merged;
}

export const explorerAddr = (a: string) => `${runtime().explorer}/address/${a}`;
export const explorerTx = (h: string) => `${runtime().explorer}/tx/${h}`;
