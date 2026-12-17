"use client";
// Hardware primitives for the control-room system: digit rolls, LED meters, tally, feed-age dots, spec rows.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MarketState } from "@/lib/api";
import { runtime } from "@/lib/runtime";
import { fmtAge } from "@/lib/format";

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

const DIGITS = "0123456789".split("");

/**
 * Odometer roll. Each digit is a 0–9 strip that slides to its value, keyed from the right so the
 * ones column stays the ones column when the number grows. Screen readers get the plain string.
 */
export function Roll({ value, className, flash = true }: { value: string; className?: string; flash?: boolean }) {
  const [armed, setArmed] = useState(false);
  const prev = useRef<number | null>(null);
  const [dir, setDir] = useState<"" | "up" | "dn">("");
  useEffect(() => { const r = requestAnimationFrame(() => setArmed(true)); return () => cancelAnimationFrame(r); }, []);
  useEffect(() => {
    const n = Number(value.replace(/[^0-9.-]/g, ""));
    if (flash && prev.current !== null && Number.isFinite(n) && n !== prev.current) {
      setDir(n > prev.current ? "up" : "dn");
      const t = setTimeout(() => setDir(""), 900);
      prev.current = n;
      return () => clearTimeout(t);
    }
    if (Number.isFinite(n)) prev.current = n;
  }, [value, flash]);
  const chars = value.split("");
  return (
    <span className={`roll ${dir ? `roll-${dir}` : ""} ${className ?? ""}`}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="roll-vis">
        {chars.map((c, i) => {
          const k = chars.length - i;
          if (!/\d/.test(c)) return <span key={`c${k}`} className="roll-c">{c}</span>;
          const d = armed ? Number(c) : 0;
          return (
            <span key={`d${k}`} className="roll-d">
              <span className="roll-s" style={{ transform: `translateY(${-d * 10}%)`, transitionDelay: `${(chars.length - i) * 28}ms` }}>
                {DIGITS.map((x) => <span key={x}>{x}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

/**
 * Segmented LED meter for magnitude. Lit segments take the direction colour (ok up, bad down);
 * the scale is `full` percent across all segments.
 */
export function Vu({ pct, segs = 10, full = 8, label, className }: { pct: number | null; segs?: number; full?: number; label?: string; className?: string }) {
  const known = pct !== null && Number.isFinite(pct);
  const mag = known ? Math.min(1, Math.abs(pct!) / full) : 0;
  const lit = known ? Math.max(pct === 0 ? 0 : 1, Math.round(mag * segs)) : 0;
  const dir = known && pct! < 0 ? "dn" : "up";
  return (
    <span className={`vu vu-${dir} ${known ? "" : "vu-off"} ${className ?? ""}`} {...(known ? { role: "meter", "aria-valuemin": 0, "aria-valuemax": full, "aria-valuenow": Math.min(full, Math.abs(pct!)) } : { role: "img" })}
      aria-label={label ?? (known ? `${Math.abs(pct!).toFixed(2)}% move, scale ${full}%` : "No reading")}>
      {Array.from({ length: segs }, (_, i) => <i key={i} className={i < lit ? "on" : ""} style={{ ["--i" as string]: i }} />)}
    </span>
  );
}

/** A dot that dims as the feed ages. Hollow once it passes the close-only threshold. */
export function FeedDot({ age, className }: { age: number | null | undefined; className?: string }) {
  if (age === null || age === undefined || !Number.isFinite(age)) return <span className={`fdot none ${className ?? ""}`} aria-hidden="true" />;
  const o = age < 90 ? 1 : age < 7200 ? Math.max(0.28, 1 - Math.log10(age / 90) / 2.1) : 0;
  return <span className={`fdot ${age >= 7200 ? "stale" : ""} ${className ?? ""}`} style={{ opacity: age >= 7200 ? 1 : o }} aria-hidden="true" />;
}

export function FeedAge({ age }: { age: number | null | undefined }) {
  return (
    <span className="fage">
      <FeedDot age={age} />
      <span className="mono">{age === null || age === undefined ? "no read" : fmtAge(age)}</span>
    </span>
  );
}

const stateText: Record<MarketState, string> = { OPEN: "OPEN", CLOSE_ONLY: "CLOSE-ONLY", HALTED: "HALTED", GATED: "GATED" };
export function StateTag({ state, reason }: { state: MarketState | null | undefined; reason?: string | null }) {
  if (!state) return <span className="stag">—</span>;
  const cls = state === "OPEN" ? "open" : state === "CLOSE_ONLY" ? "close" : "gated";
  return <span className={`stag stag-${cls}`} title={reason ?? undefined}>{stateText[state]}{reason ? <span className="sr-only">: {reason}</span> : null}</span>;
}

/** The tally lamp. Lit pink when the floor's realtime link is open. */
export function Tally({ on, label, size = "md" }: { on: boolean; label?: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`tally tally-${size} ${on ? "on" : ""}`}>
      <span className="tally-lamp" aria-hidden="true"><i /></span>
      <span className="tally-t">{label ?? (on ? "ON AIR" : "OFF AIR")}</span>
    </span>
  );
}

/** Expanded small-caps label. */
export function Lbl({ children, className, as: As = "span" }: { children: ReactNode; className?: string; as?: "span" | "div" | "h2" | "h3" | "p" }) {
  return <As className={`lbl ${className ?? ""}`}>{children}</As>;
}

/** A spec-sheet row with a dotted leader between the label and the value. */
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

/** UTC timecode, updated every second. Renders nothing until mounted so SSR and client agree. */
export function Timecode() {
  const now = useNow(1000);
  if (now === null) return <span className="tc mono" aria-hidden="true">--:--:--</span>;
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  return <time className="tc mono" dateTime={d.toISOString()}>{p(d.getUTCHours())}:{p(d.getUTCMinutes())}:{p(d.getUTCSeconds())}<span className="tc-z">UTC</span></time>;
}

/** Inline stage note: a tiny equipment tag next to the action it affects. */
export function StageTag({ stage, children }: { stage: number; children?: ReactNode }) {
  return (
    <p className="stageln">
      <span className="stageln-tag">S{stage} PREVIEW</span>
      <span>{children ?? "Contracts are not deployed. Nothing here can execute."}</span>
    </p>
  );
}
