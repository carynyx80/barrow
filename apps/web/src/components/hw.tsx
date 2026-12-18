"use client";
// Typographic primitives: prices that tick, changes with a glyph, feed age, market state, spec rows, the dateline clock.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MarketState } from "@/lib/api";
import { runtime } from "@/lib/runtime";
import { fmtAge, fmtPct, fmtPrice } from "@/lib/format";

export function useStage() {
  const [s, setS] = useState(1);
  useEffect(() => setS(runtime().stage), []);
  return s;
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * A number that marks its own change: when the value moves, the figure gets a brief lavender
 * underlay (≤400 ms, none with reduced motion) and an up or down class. No rolling digits.
 */
export function Tick({ value, className }: { value: string; className?: string }) {
  const prev = useRef<number | null>(null);
  const [dir, setDir] = useState<"" | "up" | "dn">("");
  useEffect(() => {
    const n = Number(value.replace(/[^0-9.-]/g, ""));
    if (!Number.isFinite(n)) return;
    if (prev.current !== null && n !== prev.current) {
      setDir(n > prev.current ? "up" : "dn");
      prev.current = n;
      const t = setTimeout(() => setDir(""), 420);
      return () => clearTimeout(t);
    }
    prev.current = n;
  }, [value]);
  return <span className={`tick ${dir ? `tick-${dir}` : ""} ${className ?? ""}`}>{value}</span>;
}

/** A large serif price with the decimals set smaller. */
export function BigNum({ value, max, className }: { value: string | number | null | undefined; max?: number; className?: string }) {
  const s = fmtPrice(value, max !== undefined ? { max } : {});
  const i = s.indexOf(".");
  const whole = i < 0 ? s : s.slice(0, i), dec = i < 0 ? "" : s.slice(i);
  return (
    <span className={`bignum ${className ?? ""}`}>
      <Tick value={whole} />{dec && <span className="bignum-d">{dec}</span>}
    </span>
  );
}

/** A percentage change with a direction glyph, so it reads without colour. */
export function Change({ pct, digits = 2, className }: { pct: number | null | undefined; digits?: number; className?: string }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return <span className={`chg ${className ?? ""}`}>—</span>;
  const d = pct > 0 ? "up" : pct < 0 ? "dn" : "flat";
  return (
    <span className={`chg chg-${d} ${className ?? ""}`}>
      <span aria-hidden="true">{d === "up" ? "▲" : d === "dn" ? "▼" : "■"}</span>
      {fmtPct(pct, digits)}
    </span>
  );
}

/** How old the latest oracle round is. Stale (2 h or more) is said in words. */
export function FeedAge({ age }: { age: number | null | undefined }) {
  if (age === null || age === undefined || !Number.isFinite(age)) return <span className="fage fage-none">no read</span>;
  return <span className={`fage ${age >= 7200 ? "fage-stale" : ""}`}>{fmtAge(age)}{age >= 7200 ? " · stale" : ""}</span>;
}

const stateText: Record<MarketState, string> = { OPEN: "Open", CLOSE_ONLY: "Close-only", HALTED: "Halted", GATED: "Gated" };
export function StateTag({ state, reason }: { state: MarketState | null | undefined; reason?: string | null }) {
  if (!state) return <span className="stag">—</span>;
  const cls = state === "OPEN" ? "open" : state === "CLOSE_ONLY" ? "close" : "gated";
  return <span className={`stag stag-${cls}`} title={reason ?? undefined}>{stateText[state]}{reason ? <span className="sr-only">: {reason}</span> : null}</span>;
}

/** Small capitals label. */
export function Lbl({ children, className, as: As = "span" }: { children: ReactNode; className?: string; as?: "span" | "div" | "h2" | "h3" | "p" }) {
  return <As className={`lbl ${className ?? ""}`}>{children}</As>;
}

/** A printed-form row with a dotted leader between the label and the value. */
export function Spec({ k, v, tone, title }: { k: ReactNode; v: ReactNode; tone?: "ok" | "bad" | "warn" | "muted" | "pink"; title?: string }) {
  return (
    <div className="spec" title={title}>
      <dt>{k}</dt>
      <span className="spec-dots" aria-hidden="true" />
      <dd className={tone ? `t-${tone}` : undefined}>{v}</dd>
    </div>
  );
}
export function SpecSheet({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return <dl className={`specs ${className ?? ""}`} aria-label={label}>{children}</dl>;
}

/** The dateline: today's date and the UTC time, updated every second once mounted. */
export function Dateline() {
  const now = useNow(1000);
  if (now === null) return <span className="dl-date">&nbsp;</span>;
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  const date = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <span className="dl-date">
      {date} · <time dateTime={d.toISOString()} className="mono">{p(d.getUTCHours())}:{p(d.getUTCMinutes())}:{p(d.getUTCSeconds())} UTC</time>
    </span>
  );
}

/** A sparkline of stored rounds: a plain line, no fill. Nothing is drawn without at least two rounds. */
export function Spark({ values, w = 240, h = 48, label }: { values: number[]; w?: number; h?: number; label: string }) {
  if (values.length < 2) return <span className="spark spark-none" role="img" aria-label={`${label}: no stored rounds yet`}>no stored rounds yet</span>;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const x = (i: number) => ((i / (values.length - 1)) * (w - 4) + 2).toFixed(1);
  const y = (v: number) => (h - 3 - ((v - lo) / span) * (h - 6)).toFixed(1);
  let d = `M${x(0)} ${y(values[0])}`;
  values.forEach((v, i) => { if (i) d += ` H${x(i)} V${y(v)}`; });
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={`${label}: ${values.length} stored rounds, low ${fmtPrice(lo)}, high ${fmtPrice(hi)}`} preserveAspectRatio="none">
      <line x1="0" x2={w} y1={y(values[values.length - 1])} y2={y(values[values.length - 1])} className="spark-last" />
      <path d={d} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
