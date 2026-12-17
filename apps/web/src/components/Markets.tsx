"use client";
import Link from "next/link";
import { markets as cfg } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { fmtAge, fmtPct, fmtPrice } from "@/lib/format";
import { Offline, Skel } from "./ui";

export function MarketGrid({ limit }: { limit?: number }) {
  const { data, isLoading, isError, refetch } = useMarkets();
  const list = data?.markets ?? [];
  const show = (limit ? list.slice(0, limit) : list);
  if (isLoading)
    return <div className="mkt-grid">{Array.from({ length: limit ?? 8 }, (_, i) => <div key={i} className="mkt"><Skel w={60} h={14} /><Skel w={120} h={24} /><Skel w="80%" h={12} /></div>)}</div>;
  if (isError || !list.length)
    return (
      <div style={{ display: "grid", gap: 12 }}>
        <Offline what="API offline">Live index prices are unavailable. Showing market names only. <button className="mini" onClick={() => void refetch()}>Retry</button></Offline>
        <div className="mkt-grid">
          {(limit ? cfg.slice(0, limit) : cfg).map((m) => (
            <Link key={m.id} href={`/trade/${m.id}`} className="mkt">
              <div className="mkt-top"><b>{m.base}</b><span className="mkt-kind">{m.kind}</span></div>
              <div className="mkt-px none">No live read</div>
              <div className="mkt-sub"><span className="mkt-label">{m.label}</span>{m.launch === "gated" && <span>gated</span>}</div>
            </Link>
          ))}
        </div>
      </div>
    );
  return (
    <div className="mkt-grid">
      {show.map((m) => {
        const ch = m.change24h === null ? null : Number(m.change24h);
        return (
          <Link key={m.id} href={`/trade/${m.id}`} className="mkt"
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty("--px", `${e.clientX - r.left}px`); e.currentTarget.style.setProperty("--py", `${e.clientY - r.top}px`); }}>
            <div className="mkt-top"><b>{m.base}</b><span className="mkt-kind">{m.state === "OPEN" ? m.kind : m.state.replace("_", "-")}</span></div>
            {m.index ? <div className="mkt-px">{fmtPrice(m.index)}</div> : <div className="mkt-px none">{m.state === "GATED" ? "No verified feed" : "Read failed"}</div>}
            <div className="mkt-sub">
              <span className="mkt-label">{m.label}</span>
              <span className="mono">{ch !== null && Number.isFinite(ch) ? <span className={ch >= 0 ? "up" : "dn"}>{fmtPct(ch)}</span> : m.ageSec !== null ? `${fmtAge(m.ageSec)} old` : ""}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
