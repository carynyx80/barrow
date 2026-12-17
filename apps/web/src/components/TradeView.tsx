"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { feedById, marketById, markets as cfgMarkets, params } from "@squawk/config";
import { post, isOffline, type Market, type PanelResult } from "@/lib/api";
import { useMarkets } from "@/lib/data";
import { feeBpsFor, quote, type Side, type TicketQuote } from "@/lib/perps";
import { fmtPct, fmtPrice, fmtUsd } from "@/lib/format";
import { audio } from "@/lib/audio";
import { IndexChart } from "./Chart";
import { FeedAge, Lbl, Roll, Spec, SpecSheet, StateTag, Vu } from "./hw";
import { splitPx } from "./Markets";
import { NotAdvice, Offline, Skel, Synthetic, Unaudited } from "./ui";
import { OpenPositions } from "./Positions";
import { SignInKey } from "./SignInKey";
import { useGangs } from "./Gangs";
import { usdg, useAccountData } from "@/lib/account";
import { orderError, usePlaceOrder } from "@/lib/orders";
import { useSignedIn } from "@/lib/auth";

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
  const [fromVoice, setFromVoice] = useState(false);
  // Voice tickets land here as ?side=&lev=&margin= so every field is reviewed on the real ticket.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const sd = sp.get("side");
    if (sd === "long" || sd === "short") setSide(sd);
    const lv = Number(sp.get("lev"));
    if (Number.isFinite(lv) && lv >= 1) setLeverage(Math.min(Math.floor(lv), lev.base));
    const mg = sp.get("margin");
    if (mg && /^\d+(\.\d+)?$/.test(mg)) setMargin(mg);
    if (sp.get("from") === "voice") setFromVoice(true);
  }, [lev.base]);
  const index = live?.index ? Number(live.index) : NaN;
  const q = useMemo(
    () => (cfg && live?.index ? quote({ kind, indexRaw: live.indexRaw, decimals: live.decimals, index: live.index, depthUsd: cfg.depthUsd, side, margin, leverage }) : null),
    [cfg, kind, live?.index, live?.indexRaw, live?.decimals, side, margin, leverage],
  );
  const feed = cfg?.feedId ? feedById(cfg.feedId) : undefined;
  const hasFeed = !!cfg?.feedId;
  const state = live?.state ?? (hasFeed ? null : "GATED");

  if (!cfg) {
    return (
      <div className="tv-404">
        <span className="mono">NO CARRIER</span>
        <h1>No market called {marketId}</h1>
        <p>Squawk lists markets only when a verified price feed exists.</p>
        <Link className="key key-ghost" href="/trade/BTC-USD">Tune to BTC-USD</Link>
      </div>
    );
  }
  const ch = live?.change24h != null ? Number(live.change24h) : null;
  const { whole, dec } = splitPx(live?.index);

  return (
    <div className="tv">
      <nav className="mstrip" aria-label="Markets">
        {cfgMarkets.map((m, i) => (
          <Link key={m.id} href={`/trade/${m.id}`} className={m.id === cfg.id ? "on" : ""} aria-current={m.id === cfg.id ? "page" : undefined}>
            <span className="mono">{String(i + 1).padStart(2, "0")}</span>{m.base}{m.launch === "gated" && <span className="mstrip-g mono" aria-label="gated">⌀</span>}
          </Link>
        ))}
      </nav>

      <header className="tv-head">
        <div className="tv-id">
          <div className="phead-k"><span className="phead-ch mono">CH 03</span><span className="lbl">Perps · {kind.toLowerCase()} · {feed ? `Chainlink ${feed.description}` : "no verified feed"}</span></div>
          <h1 className="tv-sym">{cfg.base}<span>-USD</span><small>{cfg.label}</small></h1>
        </div>
        <div className="tv-px">
          {isLoading ? <Skel w={360} h={110} /> : live?.index ? (
            <span className="bigpx tv-big"><Roll value={whole} className="bigpx-w" />{dec && <Roll value={dec} className="bigpx-d" />}</span>
          ) : <span className="bigpx bigpx-none tv-big">{isError ? "NO SIGNAL" : hasFeed ? "NO READ" : "GATED"}</span>}
        </div>
        <div className="tv-meta">
          <span className="mon-cell"><Lbl>24h</Lbl><span className={`mono ${ch === null ? "t-muted" : ch >= 0 ? "t-ok" : "t-bad"}`}>{ch === null ? "—" : fmtPct(ch)}</span><Vu pct={ch} segs={12} label={`${cfg.base} 24 hour move`} /></span>
          <span className="mon-cell"><Lbl>Feed</Lbl><FeedAge age={live?.ageSec} /></span>
          <span className="mon-cell"><StateTag state={state} reason={live?.stateReason ?? (hasFeed ? null : "No verified feed")} /></span>
          <span className="tv-tags">{kind !== "CRYPTO" && <Synthetic />}<Unaudited /></span>
        </div>
      </header>
      {(fromVoice || cfg.note || isError) && (
        <div className="tv-notes">
          {fromVoice && <p className="note info" role="status">Filled from your voice order. Check side, margin and leverage on the ticket before anything else.</p>}
          {cfg.note && <p className="note">{cfg.note}</p>}
          {isError && <Offline what="API offline">No live index read, so the ticket cannot price an order. Nothing is estimated from stale or invented numbers.</Offline>}
        </div>
      )}

      <div className="tv-g">
        <div className="tv-main">
          <IndexChart marketId={cfg.id} hasFeed={hasFeed} live={Number.isFinite(index) ? index : null} />
          <a href="#ticket" className="tk-jump"><span className="mono">{side.toUpperCase()} · {leverage}× · ${margin || "0"}</span><b>Open ticket ↓</b></a>
          <div className="tv-sub">
            <RiskColumn q={q} margin={marginN} base={cfg.base} side={side} index={index} />
            <ConsensusPanel marketId={cfg.id} side={side} leverage={leverage} sizeUsd={q?.notional ?? 0} />
          </div>
          <section className="tv-pos" aria-labelledby="pos-h">
            <div className="tv-box-h"><h2 id="pos-h"><span className="sect-n mono">F</span>Positions</h2><span className="mono t-muted">{cfg.id} · isolated · live</span></div>
            <OpenPositions marketId={cfg.id} spot={false} />
          </section>
        </div>

        <aside className="ticket" id="ticket" aria-label="Order ticket">
          <div className="ticket-h"><Lbl>Order ticket</Lbl><span className="mono">{cfg.id} · ISOLATED</span></div>
          <div className="keys2" role="group" aria-label="Side">
            <button className={`key2 key2-l ${side === "long" ? "on" : ""}`} onClick={() => { setSide("long"); audio.play("copy"); }} aria-pressed={side === "long"}>
              <i className="led" aria-hidden="true" /><b>LONG</b><small>gains if the index rises</small>
            </button>
            <button className={`key2 key2-s ${side === "short" ? "on" : ""}`} onClick={() => { setSide("short"); audio.play("fade"); }} aria-pressed={side === "short"}>
              <i className="led" aria-hidden="true" /><b>SHORT</b><small>gains if the index falls</small>
            </button>
          </div>

          <div className="mfield">
            <label htmlFor="margin" className="mfield-h"><Lbl>Margin</Lbl><FreeBal /></label>
            <div className="mfield-row">
              <span className="mfield-cur" aria-hidden="true">$</span>
              <input id="margin" className="mfield-in" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" autoComplete="off" />
            </div>
            <div className="presets" role="group" aria-label="Margin presets">
              {["25", "100", "250", "1000"].map((p) => <button key={p} className={margin === p ? "on" : ""} onClick={() => setMargin(p)} aria-pressed={margin === p}>${Number(p).toLocaleString("en-US")}</button>)}
            </div>
          </div>

          <div className="fader">
            <div className="fader-h"><label htmlFor="lev"><Lbl>Leverage</Lbl></label><span className="fader-v mono">{String(leverage).padStart(2, "0")}<small>×</small></span></div>
            <div className="fader-track">
              <input id="lev" type="range" min={1} max={lev.base} step={1} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))}
                style={{ ["--f" as string]: `${((leverage - 1) / Math.max(1, lev.base - 1)) * 100}%` }} aria-valuetext={`${leverage} times`} />
              <div className="fader-ticks" aria-hidden="true">
                {Array.from({ length: lev.base }, (_, i) => <i key={i} className={i + 1 <= leverage ? "on" : ""}><span className="mono">{i + 1 === 1 || i + 1 === lev.base || (lev.base > 5 && (i + 1) % 5 === 0) ? `${i + 1}×` : ""}</span></i>)}
              </div>
            </div>
            <p className="fader-lock mono">{lev.base}× cap on {kind.toLowerCase()} · enforced by the server</p>
          </div>

          <SpecSheet className="ticket-specs" label="Ticket preview">
            <Spec k="Notional" v={q ? fmtUsd(q.notional) : "—"} />
            <Spec k="Size" v={q ? `${q.size.toPrecision(5)} ${cfg.base}` : "—"} />
            <Spec k="Est. fill · zero skew" v={q ? fmtPrice(q.fill, { max: 4 }) : "—"} />
            <Spec k="Premium after fill" v={q ? `${q.premiumBps > 0 ? "+" : ""}${q.premiumBps.toFixed(2)} bps` : "—"} tone={q && Math.abs(q.premiumBps) > params.maxPremiumBps.value * 0.7 ? "warn" : undefined} />
            <Spec k={`Open fee · ${q?.feeBps ?? feeBpsFor(kind)} bps`} v={q ? fmtUsd(q.openFee, 6) : "—"} />
            <Spec k="Margin after fee" v={q ? fmtUsd(q.marginNet, 6) : "—"} />
            <Spec k="Funding" v="premium-based, every 15 s" tone="muted" />
            <Spec k="Liquidation" v={q ? (q.liqPrice === null ? "none" : fmtPrice(q.liqPrice, { max: 4 })) : "—"} tone="bad" />
          </SpecSheet>

          <div className="impact">
            <Lbl>Your impact</Lbl>
            <Vu pct={q ? Math.abs(q.premiumBps) / 100 : null} segs={12} full={params.maxPremiumBps.value / 100} label="Price impact of this order against the premium bound" />
            <span className="mono">{q ? `${Math.abs(q.premiumBps).toFixed(2)} / ${params.maxPremiumBps.value} bps` : "—"}</span>
          </div>
          <p className="capline mono">PROFIT CAP {params.profitCapMultiple.value}× MARGIN AFTER FEE{q ? (q.capPrice > 0 ? ` · payout up to ${fmtUsd(q.maxPayout)}, reached at ${fmtPrice(q.capPrice, { max: 4 })}` : ` · ${fmtUsd(q.maxGain)}; a short this size can't reach it before ${cfg.base} hits 0`) : ""}</p>
          {q?.rejected && <p className="note bad" role="alert">{q.rejected}. Lower the size.</p>}

          <Submit marketId={cfg.id} side={side} margin={margin} leverage={leverage} state={state} rejected={q?.rejected ?? null} />
          <p className="ticket-fine">Trades settle on Squawk&apos;s books. Entry and exit fill at a price pegged to the live Chainlink index; unrealized PnL and liquidation use the index itself. A position closed within {params.minHoldSec.value}s of opening keeps losses but not gains.</p>
        </aside>
      </div>
    </div>
  );
}

function LiqBar({ q, side, index }: { q: TicketQuote; side: Side; index: number }) {
  if (q.liqPrice === null || q.liqDistancePct === null || !Number.isFinite(index)) return <p className="t-muted mono">No liquidation price at this size.</p>;
  const d = q.liqDistancePct;
  const span = Math.max(d * 1.5, 4);
  // position along the bar in percent; long liq sits left of the index, short liq right
  const pos = (p: number) => 50 + (((p - index) / index) * 100 / span) * 50;
  const liqPos = Math.max(2, Math.min(98, pos(q.liqPrice)));
  const idxPos = 50;
  const fillPos = Math.max(0, Math.min(100, pos(q.fill)));
  const tone = d < 5 ? "bad" : d < 15 ? "warn" : "ok";
  const left = Math.min(liqPos, idxPos), width = Math.abs(idxPos - liqPos);
  return (
    <div className={`liq liq-${tone}`}>
      <div className="liq-track" aria-hidden="true">
        <span className="liq-zone" style={side === "long" ? { left: 0, width: `${liqPos}%` } : { left: `${liqPos}%`, right: 0 }} />
        <span className="liq-run" style={{ left: `${left}%`, width: `${width}%` }} />
        <span className="liq-mk liq-mk-liq" style={{ left: `${liqPos}%` }}><span className="mono">LIQ {fmtPrice(q.liqPrice, { max: 2 })}</span></span>
        <span className="liq-mk liq-mk-idx" style={{ left: `${idxPos}%` }}><span className="mono">INDEX {fmtPrice(index)}</span></span>
        <span className="liq-mk liq-mk-fill" style={{ left: `${fillPos}%` }} />
      </div>
      <p className="sr-only">Liquidation at {fmtPrice(q.liqPrice)}, {d.toFixed(2)}% {side === "long" ? "below" : "above"} the index at {fmtPrice(index)}.</p>
    </div>
  );
}

function ConsensusPanel({ marketId, side, leverage, sizeUsd }: { marketId: string; side: Side; leverage: number; sizeUsd: number }) {
  const m = useMutation({ mutationFn: () => post<PanelResult>("/v1/ai/panel", { marketId, side, leverage, sizeUsd }) });
  const res = m.data;
  const offline = (res && res.status === "offline") || (m.error && isOffline(m.error));
  const counts = res && res.status === "ok" ? res.answers.reduce((a, x) => ({ ...a, [x.stance]: (a[x.stance] ?? 0) + 1 }), {} as Record<string, number>) : null;
  return (
    <section className="tv-box" aria-labelledby="cons-h">
      <div className="tv-box-h"><h2 id="cons-h"><span className="sect-n mono">E</span>Consensus panel</h2><NotAdvice /></div>
      <p className="tv-box-p">Several models answer the same question about this ticket, built only from verified inputs. The panel never places or changes orders, and models can be wrong.</p>
      {offline ? (
        <Offline what="Panel offline">No model providers are configured{m.error ? ", or the API is unreachable" : ""}. The panel stays dark rather than guess.</Offline>
      ) : m.isError ? (
        <p className="note bad">{(m.error as Error).message}</p>
      ) : res && res.status === "ok" ? (
        <>
          <p className="mono t-muted">Agreement: {Object.entries(counts ?? {}).map(([k, v]) => `${v} ${k}`).join(" · ")}</p>
          <div className="cons">
            {res.answers.map((a) => (
              <article key={a.provider + a.model} className="cons-c">
                <header><b>{a.provider}</b><span className={`mono st-${a.stance}`}>{a.stance.toUpperCase()} · {a.confidence}</span></header>
                <ul>{a.thesis.map((t, i) => <li key={i}>{t}</li>)}</ul>
                <p className="t-muted">Risks: {a.risks.join("; ")}</p>
                <p className="t-muted">Invalidation: {a.invalidation}</p>
              </article>
            ))}
          </div>
        </>
      ) : (
        <button className="key key-ghost" onClick={() => m.mutate()} disabled={m.isPending || sizeUsd <= 0}>{m.isPending ? "Asking the panel…" : "Ask the panel"}</button>
      )}
    </section>
  );
}

function RiskColumn({ q, margin, base, side, index }: { q: TicketQuote | null; margin: number; base: string; side: Side; index: number }) {
  return (
    <section className="tv-box" aria-labelledby="risk-h">
      <div className="tv-box-h"><h2 id="risk-h"><span className="sect-n mono">D</span>Risk</h2><span className="mono t-muted">computed in your browser</span></div>
      {!q ? (
        <p className="tv-box-p">Needs a live index price and a margin amount.</p>
      ) : (
        <>
          <div className="risk-nums">
            <div>
              <Lbl>To liquidation</Lbl>
              <b className={`risk-big ${q.liqDistancePct === null ? "" : q.liqDistancePct < 5 ? "t-bad" : q.liqDistancePct < 15 ? "t-warn" : ""}`}>{q.liqDistancePct === null ? "n/a" : <>{q.liqDistancePct.toFixed(2)}<small>%</small></>}</b>
            </div>
            <div><Lbl>Max loss</Lbl><b className="risk-big">{fmtUsd(margin)}</b></div>
          </div>
          <LiqBar q={q} side={side} index={index} />
          <SpecSheet>
            {q.liqDistancePct !== null && <Spec k={`A ${q.liqDistancePct.toFixed(2)}% move ${side === "long" ? "down" : "up"} in ${base}`} v="liquidates" tone="bad" />}
            <Spec k="Maintenance margin" v={`${(q.mmr * 100).toFixed(1)}% of notional`} />
            <Spec k="Profit cap" v={`${fmtUsd(q.maxGain)} max gain`} />
            <Spec k="Math" v="@squawk/perps-math" />
          </SpecSheet>
        </>
      )}
    </section>
  );
}

function FreeBal() {
  const a = useAccountData();
  if (!a.signedIn) return <span className="mono">USDG · from your Squawk balance</span>;
  return <span className="mono">USDG · free {a.data ? usdg(a.data.balance) : "…"}</span>;
}

/** Post to Gang, the submit key, and the server's answer, inline. */
export function Submit({ marketId, side, margin, leverage, state, rejected, spot }: { marketId: string; side: Side; margin: string; leverage: number; state: Market["state"] | null; rejected: string | null; spot?: boolean }) {
  const { signedIn } = useSignedIn();
  const gangs = useGangs();
  const acct = useAccountData();
  const order = usePlaceOrder();
  const [postIt, setPostIt] = useState(false);
  const [gangId, setGangId] = useState("");
  const list = gangs.data?.gangs ?? [];
  useEffect(() => { if (postIt && !gangId && list[0]) setGangId(list[0].id); }, [postIt, gangId, list]);
  useEffect(() => { order.reset(); }, [marketId, side, margin, leverage]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Number(margin);
  const free = acct.data ? Number(acct.data.balance) : null;
  const lacking = free !== null && Number.isFinite(n) && n > free;
  const blocked = state === "GATED" ? "GATED · NO FEED" : state === "CLOSE_ONLY" ? "CLOSE-ONLY · NO NEW RISK" : state === "HALTED" ? "HALTED" : null;
  const can = signedIn && !blocked && !rejected && Number.isFinite(n) && n > 0 && !lacking && !order.isPending;
  const submit = () => order.mutate({ marketId, side, marginUsd: margin, leverage: spot ? 1 : leverage, ...(spot ? { spot: true } : {}), ...(postIt && gangId ? { postToGangId: gangId } : {}) });
  return (
    <>
      <div className="postg">
        <label className="toggle">
          <span><b>Post to Gang</b><small>{spot ? "Your buy becomes a live call with 3:00 on the clock" : "Turns this trade into a live call with 3:00 on the clock"}</small></span>
          <span className="sw"><input type="checkbox" checked={postIt} disabled={!signedIn || !list.length} onChange={(e) => setPostIt(e.target.checked)} aria-label="Post to Gang" /><span aria-hidden="true" /></span>
        </label>
        {postIt && (
          <div className="postg-pick" role="radiogroup" aria-label="Gang to post to">
            {list.slice(0, 8).map((g) => (
              <button key={g.id} type="button" role="radio" aria-checked={gangId === g.id} className={`postg-g ${gangId === g.id ? "on" : ""}`} onClick={() => setGangId(g.id)}><i aria-hidden="true" />{g.name}</button>
            ))}
          </div>
        )}
        {signedIn && !gangs.isLoading && !gangs.isError && !list.length && <p className="mono t-muted postg-none">No Gangs to post to. <Link className="xlink" href="/gangs/new">Open one</Link>.</p>}
      </div>
      {!signedIn ? <SignInKey block label="Sign in to trade" />
        : blocked ? <button className="key key-label key-block" disabled>{blocked}</button>
        : (
          <button className={`key key-block key-lg key-fire ${spot || side === "long" ? "fire-l" : "fire-s"}`} disabled={!can} onClick={submit}>
            {order.isPending ? "Sending to the book…" : lacking ? "Not enough free balance" : spot ? `Buy ${marketId.split("-")[0]} · $${margin || "0"}` : `${side === "long" ? "Long" : "Short"} ${marketId} · ${leverage}×`}
          </button>
        )}
      {order.error && <p className="note bad" role="alert">{orderError(order.error)}</p>}
      {lacking && <p className="mono t-muted postg-none"><Link className="xlink" href="/portfolio">Deposit USDG</Link> to trade this size.</p>}
    </>
  );
}
