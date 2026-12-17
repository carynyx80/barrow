"use client";
import Link from "next/link";
import { useState } from "react";
import { markets as cfgMarkets } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { fmtPct, fmtPrice } from "@/lib/format";
import { Vu } from "./hw";

// Ticker tape of live index prices with a five-segment meter of each 24h move.
// If the API is unreachable it carries market names only, never a number.
export function Ticker({ variant = "bar" }: { variant?: "bar" | "intro" }) {
  const { data, isError, isLoading } = useMarkets();
  const [paused, setPaused] = useState(false);
  const rows = data?.markets?.length
    ? data.markets.map((m) => ({ id: m.id, base: m.base, index: m.index, ch: m.change24h, state: m.state as string | null }))
    : cfgMarkets.map((m) => ({ id: m.id, base: m.base, index: null as string | null, ch: null as string | null, state: m.launch === "gated" ? "GATED" : null }));
  const items = (dup: boolean) =>
    rows.map((r) => {
      const ch = r.ch === null ? null : Number(r.ch);
      const ok = ch !== null && Number.isFinite(ch);
      return (
        <Link key={(dup ? "d" : "") + r.id} href={`/trade/${r.id}`} className="tk" tabIndex={dup || variant === "intro" ? -1 : 0} aria-hidden={dup || undefined}>
          <b>{r.base}</b>
          {r.index ? <span className="mono tk-px">{fmtPrice(r.index)}</span> : <span className="mono tk-none">{r.state === "GATED" ? "GATED" : "—"}</span>}
          {ok ? <span className={`mono tk-ch ${ch! >= 0 ? "t-ok" : "t-bad"}`}>{fmtPct(ch)}</span> : null}
          {ok ? <Vu pct={ch} segs={5} full={6} className="vu-xs" label={`${r.base} 24 hour move`} /> : null}
          {r.state === "CLOSE_ONLY" ? <span className="tk-flag mono">C/O</span> : null}
        </Link>
      );
    });
  return (
    <section className={`tape ${variant === "intro" ? "tape-intro" : ""} ${paused ? "paused" : ""}`} aria-label="Index prices ticker">
      {variant === "bar" && (
        <div className="tape-tag">
          <span className="lbl">{isError ? "API OFFLINE" : isLoading ? "TUNING" : "INDEX"}</span>
        </div>
      )}
      <div className="tape-win">
        <div className="tape-track">{items(false)}{items(true)}</div>
      </div>
      {variant === "bar" && (
        <button className="tape-btn mono" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Resume ticker" : "Pause ticker"} aria-pressed={paused}>
          {paused ? "▶" : "❚❚"}
        </button>
      )}
    </section>
  );
}
