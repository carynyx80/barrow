export function fmtPrice(v: string | number | null | undefined, opts: { min?: number; max?: number } = {}): string {
  if (v === null || v === undefined || v === "") return "";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  const max = opts.max ?? (abs >= 1000 ? 2 : abs >= 1 ? 2 : 4);
  const min = opts.min ?? Math.min(2, max);
  return n.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });
}
export const fmtUsd = (v: number | string | null | undefined, max = 2) => {
  const s = fmtPrice(v, { max, min: Math.min(2, max) });
  return s ? `$${s}` : "";
};
export function fmtPct(v: string | number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}
export function fmtAge(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return "";
  if (sec < 60) return `${Math.max(0, Math.round(sec))}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) { const h = Math.floor(sec / 3600); const m = Math.round((sec % 3600) / 60); return m ? `${h}h ${m}m` : `${h}h`; }
  return `${Math.floor(sec / 86400)}d ${Math.round((sec % 86400) / 3600)}h`;
}
export const short = (a?: string | null, l = 6, r = 4) => (a ? (a.length > l + r + 2 ? `${a.slice(0, l)}…${a.slice(-r)}` : a) : "");
export const toMs = (t: number | string | null | undefined) => {
  if (t === null || t === undefined) return NaN;
  if (typeof t === "number") return t < 1e12 ? t * 1000 : t;
  const n = Number(t);
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  return Date.parse(t);
};
export function fmtTime(t: number | string | null | undefined): string {
  const ms = toMs(t);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}
export function fmtAgo(t: number | string | null | undefined): string {
  const ms = toMs(t);
  if (!Number.isFinite(ms)) return "";
  return `${fmtAge((Date.now() - ms) / 1000)} ago`;
}
export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("en-US"));

/** Market id ("BTC-USD") as people read it ("BTC/USD"). Use for display only, never in URLs or API calls. */
export const pair = (id: string | null | undefined): string => (id ?? "").replace(/-/g, "/");
