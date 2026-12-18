import { runtime } from "./runtime";

export type MarketState = "OPEN" | "CLOSE_ONLY" | "HALTED" | "GATED";
export interface Market {
  id: string; label: string; base: string; kind: "CRYPTO" | "EQUITY" | "ETF";
  launch: "stage2" | "after-checks" | "gated";
  feed: { id: string; description: string; address: string } | null;
  index: string | null; indexRaw?: string | null; decimals?: number | null; roundId?: string | null;
  updatedAt: number | null; ageSec: number | null;
  state: MarketState; stateReason: string | null; oraclePaused?: boolean | null; change24h: string | null; note?: string;
}
export interface Candle { t: number; o: string; h: string; l: string; c: string }
export interface Author { address: string | null; handle: string | null }
export interface Message { id: string; gangId: string; author: Author; body: string; createdAt: number | string; kind: "chat" | "system" }
export interface Gang {
  id: string; name: string; slug: string; owner: string | null; visibility: string; system?: boolean; memberCap?: number;
  memberCount: number; messageCount: number; createdAt: number | string; lastMessageAt: number | string | null;
}
export interface GangDetail { gang: Gang; members: { address: string; handle: string | null; role: string }[]; messages: Message[]; calls: Call[]; presence?: number }
export interface Call {
  id: string; gangId?: string | null; caller?: Author; marketId?: string; market?: string; venue?: "SPOT" | "PERP";
  side: "long" | "short" | "LONG" | "SHORT" | "BUY" | "SELL"; leverage?: number; sizeBucket?: string; sizeUsd?: string;
  callerFill?: string | null; indexAtPost?: string | null; indexNow?: string | null; postedAt: number | string; windowEnds: number | string;
  copies?: number; fades?: number; callerExitedEarly?: boolean; status?: "open" | "closed";
}
export const callMarket = (c: Call) => c.marketId ?? c.market ?? "";
export const callLong = (c: Call) => /^(long|buy)$/i.test(c.side);
export interface CallCopy { owner: string; handle: string | null; kind: "copy" | "fade"; sizeUsd: string; fill: string; createdAt: number | string }

/* ---------- off-chain account (api-contract-offchain.md) ---------- */
export interface Deposit { id: string; txHash: string; amount: string; status: "pending" | "credited" | "orphaned"; confirmations: number; createdAt: number | string }
export interface Withdrawal { id: string; amount: string; to: string; status: "queued" | "sending" | "paid" | "rejected"; txHash: string | null; createdAt: number | string; paidAt: number | string | null; reason?: string | null; owner?: string; auto?: boolean; autoNote?: string }
export interface AccountData { address: string; handle: string | null; balance: string; held: string; equity: string; unrealizedPnl: string; deposits: Deposit[]; withdrawals: Withdrawal[] }
export interface DepositInfo { companyWallet: string; token: { symbol: string; address: string; decimals: number }; chainId: number; minDeposit: string; confirmations: number; note?: string; autoPayout?: { maxPerWithdrawal: string; minAccountAgeH: number } | null }
export interface Position {
  id: string; marketId: string; side: "long" | "short"; size: string; entry: string; margin: string; leverage: number; notional: string;
  liqPrice: string | null; pnl: string | null; fundingOwed: string | null; openedAt: number | string; closedAt: number | string | null;
  status: "open" | "closed" | "liquidated"; callId: string | null; kind: "own" | "copy" | "fade"; realizedPnl: string | null; spot?: boolean;
}
export interface OrderBody { marketId: string; side: "long" | "short"; marginUsd: string; leverage: number; maxSlippageBps?: number; callId?: string; kind?: "copy" | "fade"; postToGangId?: string; spot?: boolean }
export interface OrderResult {
  position: Position;
  fill: string | { price: string; index?: string; markAfter?: string; premiumBpsAfter?: number };
  fee: string | { open: string; copy?: string; total: string };
  call?: Call | null;
}
export const fillPrice = (f: OrderResult["fill"]) => (typeof f === "string" ? f : f?.price ?? null);
export const feeTotal = (f: OrderResult["fee"]) => (typeof f === "string" ? f : f?.total ?? null);
export interface CloseResult { position: Position; pnl: string; fee: string; funding?: string; payout?: string; exitPrice?: string }
export interface Reserves { companyWallet: string; reservesUsdg: string | null; liabilities: string; freeReserves: string; reservedProfit: string; block: number | null; checkedAt: number | string }
export interface AdminOverview { reserves: string; liabilities: string; freeReserves: string; reservedProfit: string; openInterest: { marketId: string; long: string; short: string }[]; fees: { bucket: string; amount: string }[]; users: number; payout?: PayoutOverview }
export interface PayoutOverview {
  enabled: boolean; reason: string | null; address: string | null; maxPerWithdrawal: string; dailyLimit: string; minAccountAgeH: number; minGasEth: string;
  lastTickAt: number | null; lastError: string | null; usdg: string | null; eth: string | null; paidLast24h: string; sending: number;
}
export interface LeaderRow { rank: number; address: string; handle: string | null; calls: number; copiedVolume: string; hitRate1h: string | number | null; copierMedianPnlPct: string | number | null; earnings: string }
export interface ApiKey { id: string; label: string; maxOrderUsd: string | number; maxLeverage: number; maxDailyLossUsd: string | number; markets?: string[] | null; expiresAt: number | string; createdAt?: number | string; lastUsedAt?: number | string | null; revokedAt?: number | string | null; prefix?: string }

export interface ProofData {
  checkedAt: number; block: number | null; chainId: number | null;
  tokens: { symbol: string; address: string; expectedDecimals: number; decimals: number | null; totalSupply: string | null; codeSize: number | null; ok: boolean; vId: string; enabled: boolean }[];
  feeds: { id: string; address: string; description: string | null; decimals: number | null; answer: string | null; updatedAt: number | null; ok: boolean }[];
  uniswap: { name: string; address: string; codeSize: number | null; ok: boolean }[];
  denylist: { address: string; what: string; why: string; codeSize: number | null }[];
  contracts: { name: string; address: string | null; status: string }[];
}
export interface PanelAnswer { provider: string; model: string; stance: "bull" | "bear" | "neutral"; confidence: number; thesis: string[]; risks: string[]; invalidation: string }
export type PanelResult = { status: "offline" } | { status: "ok"; inputs: Record<string, unknown>; answers: PanelAnswer[] };
// Mirrors @squawk/voice-grammar TicketSchema (POST /v1/voice/parse).
export type VoiceAction = "long" | "short" | "buy" | "sell" | "close" | "reduce" | "copy" | "fade" | "cancel";
export interface VoiceTicket {
  action: VoiceAction; marketId?: string; side?: "long" | "short" | "buy" | "sell";
  leverage?: number; sizeUsd?: number; handle?: string;
}
export type VoiceResult =
  | { ok: true; ticket: VoiceTicket }
  | { ok: false; reason: "clarify" | "no-match"; detail?: string; transcript: string };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const API_OFFLINE = "API offline";

export async function api<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const direct = runtime().apiUrl;
  if (!direct) throw new ApiError(0, API_OFFLINE);
  // In the browser go through the same-origin proxy so the session cookie is first-party (Safari blocks it otherwise).
  const base = typeof window === "undefined" ? direct : "/sq-api";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? 9000);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      credentials: "include",
      signal: ctrl.signal,
      headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, API_OFFLINE);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      if (j && typeof j.message === "string") msg = j.message;
      else if (j && typeof j.error === "string") msg = j.error;
    } catch { /* body was not JSON */ }
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const post = <T>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const del = <T>(path: string) => api<T>(path, { method: "DELETE" });

export const isOffline = (e: unknown) => e instanceof ApiError && e.status === 0;
