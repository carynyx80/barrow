"use client";
import Link from "next/link";
import { useState } from "react";
import { markets as cfgMarkets } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { fmtPct, fmtPrice } from "@/lib/format";
import { Icon } from "./Icon";

// Ticker tape of live index prices. If the API is unreachable it carries market names only.
export function Ticker({ variant = "bar" }: { variant?: "bar" | "intro" }) {
  const { data, isError, isLoading } = useMarkets();
  const [paused, setPaused] = useState(false);
  const rows = data?.markets?.length
    ? data.markets.map((m) => ({ id: m.id, base: m.base, index: m.index, ch: m.change24h, state: m.state }))
    : cfgMarkets.map((m) => ({ id: m.id, base: m.base, index: null as string | null, ch: null as string | null, state: m.launch === "gated" ? "GATED" : null }));
  const items = (dup: boolean) =>
    rows.map((r) => {
      const ch = r.ch === null ? null : Number(r.ch);
      return (
        <Link key={(dup ? "d" : "") + r.id} href={`/trade/${r.id}`} className="tk-item" tabIndex={dup ? -1 : 0} aria-hidden={dup || undefined}>
          <b>{r.base}</b>
          {r.index ? <span className="mono num">{fmtPrice(r.index)}</span> : null}
          {ch !== null && Number.isFinite(ch) ? <span className={`mono ${ch >= 0 ? "up" : "dn"}`}>{fmtPct(ch)}</span> : null}
          {r.state === "GATED" ? <span className="tk-gated">gated</span> : null}
        </Link>
      );
    });
  return (
    <div className={`tape ${variant === "intro" ? "tape-intro" : ""} ${paused ? "paused" : ""}`} aria-label="Index prices">
      {variant === "bar" && (
        <div className="tape-tag mono">
          {isError ? <span className="tape-off">API offline</span> : isLoading ? <span className="tape-load">tuning in</span> : <span className="tape-on">INDEX</span>}
        </div>
      )}
      <div className="tape-win">
        <div className="tape-track">{items(false)}{items(true)}</div>
      </div>
      {variant === "bar" && (
        <button className="tape-btn" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Resume ticker" : "Pause ticker"} aria-pressed={paused}>
          <Icon name={paused ? "play" : "pause"} size={14} />
        </button>
      )}
    </div>
  );
}
