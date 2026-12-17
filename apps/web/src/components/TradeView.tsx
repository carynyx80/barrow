"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { feedById, marketById, markets as cfgMarkets, params } from "@squawk/config";
import { post, isOffline, type Market, type PanelResult } from "@/lib/api";
import { useMarkets } from "@/lib/data";
import { quote, type Side } from "@/lib/perps";
import { fmtAge, fmtPct, fmtPrice, fmtUsd } from "@/lib/format";
import { audio } from "@/lib/audio";
import { IndexChart } from "./Chart";
import { VuMeter } from "./VuMeter";
import { Icon } from "./Icon";
import { NotAdvice, Offline, Skel, StageNote, StatePill, Synthetic, Unaudited } from "./ui";

export function TradeView({ marketId }: { marketId: string }) {
  const cfg = marketById(marketId);
  const { data, isLoading, isError } = useMarkets();
  const live: Market | undefined = data?.markets.find((m) => m.id.toLowerCase() === marketId.toLowerCase());
  const [side, setSide] = useState<Side>("long");
  const [margin, setMargin] = useState("100");
  const kind = (live?.kind ?? cfg?.kind ?? "CRYPTO") as "CRYPTO" | "EQUITY" | "ETF";
  const lev = params.leverage[kind];
  const [leverage, setLeverage] = useState(Math.min(5, lev.base));
  const marginN = Number(margin);
  const index = live?.index ? Number(live.index) : NaN;
  const q = useMemo(() => (cfg && Number.isFinite(index) ? quote({ kind, index, depthUsd: cfg.depthUsd, side, marginUsd: marginN, leverage }) : null), [cfg, kind, index, side, marginN, leverage]);
  const feed = cfg?.feedId ? feedById(cfg.feedId) : undefined;
  const hasFeed = !!cfg?.feedId;
  const state = live?.state ?? (hasFeed ? null : "GATED");

  if (!cfg) {
    return (
      <div className="empty" style={{ marginTop: 40 }}>
        <b>No market called {marketId}</b>
        <p>Squawk lists markets only when a verified price feed exists.</p>
        <Link className="btn" href="/trade/BTC-USD">Go to BTC-USD</Link>
      </div>
    );
  }

  return (
    <>
      <StageNote stage={2} live={false}>Perps are a stage 2 preview. Prices below are live index reads; the ticket computes locally and cannot submit.</StageNote>
      <nav className="mkt-switch" aria-label="Markets">
        {cfgMarkets.map((m) => <Link key={m.id} href={`/trade/${m.id}`} className={m.id === cfg.id ? "on" : ""}>{m.base}{m.launch === "gated" && <Icon name="lock" size={12} />}</Link>)}
      </nav>
      <div className="trade-head">
        <div className="trade-title">
          <h1>{cfg.id}</h1>
          {isLoading ? <Skel w={160} h={30} /> : live?.index ? <span className="trade-px">{fmtPrice(live.index)}</span> : null}
          {live?.change24h != null && <span className={`mono ${Number(live.change24h) >= 0 ? "up" : "dn"}`}>{fmtPct(live.change24h)} 24h</span>}
          {state && <StatePill state={state} reason={live?.stateReason} />}
        </div>
        <div className="badges">
          {kind !== "CRYPTO" && <Synthetic />}
          <Unaudited />
        </div>
      </div>
      {cfg.note && <p className="muted-sm" style={{ margin: "-8px 0 16px" }}>{cfg.note}</p>}
      {isError && <div style={{ marginBottom: 16 }}><Offline what="API offline">No live index read, so the ticket cannot price an order. Nothing is estimated from stale or invented numbers.</Offline></div>}

      <div className="trade-grid">
        <div>
          <IndexChart marketId={cfg.id} hasFeed={hasFeed} />
          <p className="muted-sm" style={{ marginTop: 8 }}>
            {feed ? <>Index: Chainlink {feed.description} feed{live?.ageSec != null ? <> · updated {fmtAge(live.ageSec)} ago</> : null}</> : "No verified feed on this chain."}
          </p>
        </div>

        <aside className="ticket panel" aria-label="Order ticket">
          <div className="sidetog" role="group" aria-label="Side">
            <button className={side === "long" ? "on l" : ""} onClick={() => { setSide("long"); audio.play("copy"); }} aria-pressed={side === "long"}>LONG</button>
            <button className={side === "short" ? "on s" : ""} onClick={() => { setSide("short"); audio.play("fade"); }} aria-pressed={side === "short"}>SHORT</button>
          </div>
          <label className="tbox">
            <span className="lbl"><span>Margin</span><span>Isolated</span></span>
            <span className="row">
              <input className="big" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Margin in USDG" placeholder="0" />
              <span className="tokpill"><span className="coin">$</span>USDG</span>
            </span>
          </label>
          <div className="tbox">
            <div className="lev-row"><span>Leverage</span><b>{leverage}×</b></div>
            <input className="slider" type="range" min={1} max={lev.base} step={1} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))}
              style={{ ["--fill" as string]: `${((leverage - 1) / Math.max(1, lev.base - 1)) * 100}%` }} aria-label="Leverage" />
            <div className="lev-marks"><span>1×</span><span>{lev.base}× max</span></div>
            <div className="lev-marks" style={{ marginTop: 6 }}><span className="lock" title="Higher tiers stay off until legal sign-off"><Icon name="lock" size={11} /> up to {lev.tier}× with $SQUAWK tiers, off until legal sign-off</span></div>
          </div>

          <ul className="kv-list">
            <li><span>Notional</span><em>{q ? fmtUsd(q.notional) : "—"}</em></li>
            <li><span>Size</span><em>{q ? `${q.size.toPrecision(5)} ${cfg.base}` : "—"}</em></li>
            <li><span>Est. fill (vAMM, zero skew)</span><em>{q ? fmtPrice(q.fill, { max: 4 }) : "—"}</em></li>
            <li><span>Price impact</span><em className={q && Math.abs(q.premiumBps) > params.maxPremiumBps.value * 0.7 ? "warn" : ""}>{q ? `${q.premiumBps.toFixed(2)} bps` : "—"}</em></li>
            <li><span>Open fee ({q?.feeBps ?? (kind === "CRYPTO" ? params.openFeeBpsCrypto.value : params.openFeeBpsEquity.value)} bps)</span><em>{q ? fmtUsd(q.openFee, 4) : "—"}</em></li>
            <li><span>Funding / borrow</span><em className="muted">after deploy</em></li>
            <li><span>Liquidation price</span><em className="bad">{q ? fmtPrice(q.liqPrice, { max: 4 }) : "—"}</em></li>
          </ul>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <span className="muted-sm">Your impact</span>
            <VuMeter value={q ? (q.premiumBps / params.maxPremiumBps.value) : 0} unknown={!q} label="Price impact of this order" />
          </div>
          <div className="cap-line"><Icon name="spark" size={14} />Max payout: {params.profitCapMultiple.value + 1}× margin{q ? ` (${fmtUsd(q.maxPayout)}, reached at ${fmtPrice(q.capPrice, { max: 4 })})` : ""}</div>
          {q?.rejected && <div className="note bad">{q.rejected}. Lower the size.</div>}
          <label className="setrow" style={{ minHeight: 0, padding: "4px 0", borderBottom: 0 }}>
            <span><b style={{ fontSize: 13.5 }}>Post to Gang</b><small>Turns this trade into a live call</small></span>
            <span className="switch"><input type="checkbox" disabled /><span /></span>
          </label>
          <button className="cta" disabled>Contracts not deployed yet</button>
          <p className="muted-sm" style={{ margin: 0 }}>Positions settle at the index, never the vAMM mark. A position closed within {params.minHoldSec.value}s of opening keeps losses but not gains.</p>
        </aside>
      </div>

      <div className="trade-grid-2">
        <ConsensusPanel marketId={cfg.id} side={side} leverage={leverage} sizeUsd={q?.notional ?? 0} />
        <RiskColumn q={q} margin={marginN} base={cfg.base} side={side} index={index} />
      </div>
    </>
  );
}

function ConsensusPanel({ marketId, side, leverage, sizeUsd }: { marketId: string; side: Side; leverage: number; sizeUsd: number }) {
  const m = useMutation({ mutationFn: () => post<PanelResult>("/v1/ai/panel", { marketId, side, leverage, sizeUsd }) });
  const res = m.data;
  const offline = (res && res.status === "offline") || (m.error && isOffline(m.error));
  const counts = res && res.status === "ok" ? res.answers.reduce((a, x) => ({ ...a, [x.stance]: (a[x.stance] ?? 0) + 1 }), {} as Record<string, number>) : null;
  return (
    <section className="panel-2" aria-label="Consensus panel">
      <div className="panel-h"><h3>Consensus panel</h3><NotAdvice>Not advice. Models can be wrong.</NotAdvice></div>
      <p className="muted-sm" style={{ marginTop: 0 }}>Several models answer the same question about this ticket, built only from verified inputs. The panel never places or changes orders.</p>
      {offline ? (
        <Offline what="Panel offline">No model providers are configured{m.error ? ", or the API is unreachable" : ""}. The panel stays dark rather than guess.</Offline>
      ) : m.isError ? (
        <div className="note bad">{(m.error as Error).message}</div>
      ) : res && res.status === "ok" ? (
        <>
          <div className="mono muted-sm" style={{ marginBottom: 10 }}>Agreement: {Object.entries(counts ?? {}).map(([k, v]) => `${v} ${k}`).join(" · ")}</div>
          <div className="cons-cards">
            {res.answers.map((a) => (
              <article key={a.provider + a.model} className="cons-card">
                <header><b>{a.provider}</b><span className={`stance ${a.stance}`}>{a.stance} · {a.confidence}</span></header>
                <ul>{a.thesis.map((t, i) => <li key={i}>{t}</li>)}</ul>
                <small className="muted">Risks: {a.risks.join("; ")}</small><br />
                <small className="muted">Invalidation: {a.invalidation}</small>
              </article>
            ))}
          </div>
        </>
      ) : (
        <button className="btn btn-pink" onClick={() => m.mutate()} disabled={m.isPending || sizeUsd <= 0}>{m.isPending ? "Asking the panel…" : "Ask the panel"}</button>
      )}
    </section>
  );
}

function RiskColumn({ q, margin, base, side, index }: { q: ReturnType<typeof quote>; margin: number; base: string; side: Side; index: number }) {
  return (
    <section className="panel-2" aria-label="Risk">
      <div className="panel-h"><h3>Risk</h3><span className="muted-sm">Computed in your browser</span></div>
      {!q ? (
        <p className="muted-sm">Needs a live index price and a margin amount.</p>
      ) : (
        <>
          <div className="g2" style={{ gap: 12 }}>
            <div><small className="muted-sm">Distance to liquidation</small><div className="risk-big" style={{ color: q.liqDistancePct < 5 ? "var(--bad)" : q.liqDistancePct < 15 ? "var(--warn)" : "var(--text)" }}>{q.liqDistancePct.toFixed(2)}%</div></div>
            <div><small className="muted-sm">Max loss</small><div className="risk-big">{fmtUsd(margin + q.openFee)}</div></div>
          </div>
          <ul className="kv-list" style={{ marginTop: 12 }}>
            <li><span>A {q.liqDistancePct.toFixed(2)}% move {side === "long" ? "down" : "up"} in {base}</span><em className="bad">liquidates</em></li>
            <li><span>Maintenance margin</span><em>{(q.mmr * 100).toFixed(1)}% of notional</em></li>
            <li><span>Index now</span><em>{fmtPrice(index)}</em></li>
            <li><span>Profit cap</span><em className="pink">{fmtUsd(q.maxPayout - margin)} max gain</em></li>
          </ul>
        </>
      )}
    </section>
  );
}
