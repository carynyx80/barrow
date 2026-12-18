"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { feedById, marketById, markets as cfgMarkets, params } from "@squawk/config";
import { post, isOffline, type Market, type PanelResult } from "@/lib/api";
import { useMarkets } from "@/lib/data";
import { feeBpsFor, quote, type Side, type TicketQuote } from "@/lib/perps";
import { fmtPrice, fmtUsd } from "@/lib/format";
import { audio } from "@/lib/audio";
import { IndexChart } from "./Chart";
import { BigNum, Change, FeedAge, Spec, SpecSheet, StateTag } from "./hw";
import { Custodial, NotAdvice, Offline, Section, Skel, Synthetic } from "./ui";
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
      <div className="wrap nf">
        <p className="kicker">Not listed</p>
        <h1 className="head-t">No market called {marketId}</h1>
        <p className="lead-dek">Barrow lists markets only when a verified price feed exists.</p>
        <Link className="btn btn-primary" href="/trade/BTC-USD">Go to BTC–USD</Link>
      </div>
    );
  }
  const ch = live?.change24h != null ? Number(live.change24h) : null;

  return (
    <div className="wrap tv">
      <nav className="mkts" aria-label="Markets">
        <ul>
          {cfgMarkets.map((m) => (
            <li key={m.id}>
              <Link href={`/trade/${m.id}`} className={m.id === cfg.id ? "on" : ""} aria-current={m.id === cfg.id ? "page" : undefined}>
                {m.base}{m.launch === "gated" && <span className="mkts-g"> · gated</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <header className="tv-head">
        <div className="tv-id">
          <p className="head-k"><span className="head-ch">Section 02</span><span className="kicker">Perpetual · {kind.toLowerCase()}</span></p>
          <h1 className="tv-sym">{cfg.base}<span>–USD</span></h1>
          <p className="tv-name">{cfg.label} · {feed ? `priced by Chainlink ${feed.description}` : "no verified feed"}</p>
          <p className="tv-tags">{kind !== "CRYPTO" && <Synthetic />}<Custodial /></p>
        </div>
        <div className="tv-px">
          <p className="lbl">Index now</p>
          {isLoading ? <Skel w={360} h={96} /> : live?.index ? <BigNum value={live.index} className="bignum-xl" />
            : <span className="bignum bignum-xl bignum-none">{isError ? "API offline" : hasFeed ? "No read" : "Gated"}</span>}
          <p className="tv-meta">
            <span><span className="lbl">24 h</span> <Change pct={ch} /></span>
            <span><span className="lbl">Feed</span> <FeedAge age={live?.ageSec} /></span>
            <span><span className="lbl">State</span> <StateTag state={state} reason={live?.stateReason ?? (hasFeed ? null : "No verified feed")} /></span>
          </p>
        </div>
      </header>
      {(fromVoice || cfg.note || isError) && (
        <div className="tv-notes">
          {fromVoice && <p className="note info" role="status">Filled from your voice order. Check side, margin and leverage on the order form before anything else.</p>}
          {cfg.note && <p className="note">{cfg.note}</p>}
          {isError && <Offline what="API offline">No live index read, so the form cannot price an order. Nothing is estimated from stale or invented numbers.</Offline>}
        </div>
      )}

      <div className="tv-g">
        <div className="tv-main">
          <IndexChart marketId={cfg.id} hasFeed={hasFeed} live={Number.isFinite(index) ? index : null} />
          <div className="cols cols-6-6 tv-sub">
            <RiskColumn q={q} margin={marginN} base={cfg.base} side={side} index={index} />
            <ConsensusPanel marketId={cfg.id} side={side} leverage={leverage} sizeUsd={q?.notional ?? 0} />
          </div>
          <Section n="5" title="Your positions" id="pos-h" aside={<span>{cfg.id} · isolated</span>}>
            <OpenPositions marketId={cfg.id} spot={false} />
          </Section>
        </div>

        <aside className="ticket" id="ticket" aria-labelledby="ticket-h">
          <div className="ticket-h"><h2 id="ticket-h">Order form</h2><span className="mono">{cfg.id} · isolated margin</span></div>
          <fieldset className="tf">
            <legend className="tf-n"><span>1</span>Side</legend>
            <div className="side2">
              <button className={`side-l ${side === "long" ? "on" : ""}`} onClick={() => { setSide("long"); audio.play("copy"); }} aria-pressed={side === "long"}>
                <b><span aria-hidden="true">▲</span> Long</b><small>gains if the index rises</small>
              </button>
              <button className={`side-s ${side === "short" ? "on" : ""}`} onClick={() => { setSide("short"); audio.play("fade"); }} aria-pressed={side === "short"}>
                <b><span aria-hidden="true">▼</span> Short</b><small>gains if the index falls</small>
              </button>
            </div>
          </fieldset>

          <div className="tf">
            <div className="tf-head"><label htmlFor="margin" className="tf-n"><span>2</span>Margin</label><FreeBal /></div>
            <div className="amt">
              <span className="amt-cur" aria-hidden="true">$</span>
              <input id="margin" className="amt-in" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" autoComplete="off" />
              <span className="amt-u">USDG</span>
            </div>
            <div className="presets" role="group" aria-label="Margin presets">
              {["25", "100", "250", "1000"].map((p) => <button key={p} className={margin === p ? "on" : ""} onClick={() => setMargin(p)} aria-pressed={margin === p}>${Number(p).toLocaleString("en-US")}</button>)}
            </div>
          </div>

          <div className="tf">
            <div className="tf-head"><label htmlFor="lev" className="tf-n"><span>3</span>Leverage</label><span className="tf-v mono">{leverage}×</span></div>
            <input id="lev" className="range" type="range" min={1} max={lev.base} step={1} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} aria-valuetext={`${leverage} times`} />
            <div className="range-scale" aria-hidden="true"><span>1×</span><span>{lev.base}× cap on {kind.toLowerCase()}, enforced by the server</span></div>
          </div>

          <div className="tf">
            <h3 className="tf-n"><span>4</span>Check the figures</h3>
            <SpecSheet className="ticket-specs" label="Order preview">
              <Spec k="Notional" v={q ? fmtUsd(q.notional) : "—"} />
              <Spec k="Size" v={q ? `${q.size.toPrecision(5)} ${cfg.base}` : "—"} />
              <Spec k="Est. fill at zero skew" v={q ? fmtPrice(q.fill, { max: 4 }) : "—"} />
              <Spec k="Premium after fill" v={q ? `${q.premiumBps > 0 ? "+" : ""}${q.premiumBps.toFixed(2)} bps` : "—"} tone={q && Math.abs(q.premiumBps) > params.maxPremiumBps.value * 0.7 ? "warn" : undefined} />
              <Spec k={`Open fee, ${q?.feeBps ?? feeBpsFor(kind)} bps`} v={q ? fmtUsd(q.openFee, 6) : "—"} />
              <Spec k="Margin after fee" v={q ? fmtUsd(q.marginNet, 6) : "—"} />
              <Spec k="Funding" v="premium-based, every 15 s" tone="muted" />
              <Spec k="Liquidation" v={q ? (q.liqPrice === null ? "none" : fmtPrice(q.liqPrice, { max: 4 })) : "—"} tone="bad" />
              <Spec k="Your impact" v={q ? `${Math.abs(q.premiumBps).toFixed(2)} of ${params.maxPremiumBps.value} bps` : "—"} />
            </SpecSheet>
            <p className="capline">Profit cap {params.profitCapMultiple.value}× margin after fee{q ? (q.capPrice > 0 ? `: payout up to ${fmtUsd(q.maxPayout)}, reached at ${fmtPrice(q.capPrice, { max: 4 })}.` : `: ${fmtUsd(q.maxGain)}; a short this size can't reach it before ${cfg.base} hits 0.`) : "."}</p>
            {q?.rejected && <p className="note bad" role="alert">{q.rejected}. Lower the size.</p>}
          </div>

          <div className="ticket-submit">
            <Submit marketId={cfg.id} side={side} margin={margin} leverage={leverage} state={state} rejected={q?.rejected ?? null} />
          </div>
          <p className="ticket-fine">Trades settle on Barrow&apos;s books. Entry and exit fill at a price pegged to the live Chainlink index; unrealized PnL and liquidation use the index itself. A position closed within {params.minHoldSec.value}s of opening keeps losses but not gains.</p>
        </aside>
      </div>
    </div>
  );
}

function LiqBar({ q, side, index }: { q: TicketQuote; side: Side; index: number }) {
  if (q.liqPrice === null || q.liqDistancePct === null || !Number.isFinite(index)) return <p className="t-muted">No liquidation price at this size.</p>;
  const d = q.liqDistancePct;
  const span = Math.max(d * 1.5, 4);
  // position along the scale in percent; a long's liquidation sits left of the index, a short's to the right
  const pos = (p: number) => 50 + (((p - index) / index) * 100 / span) * 50;
  const liqPos = Math.max(2, Math.min(98, pos(q.liqPrice)));
  const tone = d < 5 ? "bad" : d < 15 ? "warn" : "ok";
  const left = Math.min(liqPos, 50), width = Math.abs(50 - liqPos);
  return (
    <div className={`liq liq-${tone}`}>
      <div className="liq-track" aria-hidden="true">
        <span className="liq-zone" style={side === "long" ? { left: 0, width: `${liqPos}%` } : { left: `${liqPos}%`, right: 0 }} />
        <span className="liq-run" style={{ left: `${left}%`, width: `${width}%` }} />
        <span className="liq-mk liq-mk-liq" style={{ left: `${liqPos}%` }}><span>Liq. {fmtPrice(q.liqPrice, { max: 2 })}</span></span>
        <span className="liq-mk liq-mk-idx" style={{ left: "50%" }}><span>Index {fmtPrice(index)}</span></span>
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
    <Section n="4" title="Consensus panel" id="cons-h" aside={<NotAdvice />}>
      <p className="body-s">Several models answer the same question about this order, built only from verified inputs. The panel never places or changes orders, and models can be wrong.</p>
      {offline ? (
        <Offline what="Panel offline">No model providers are configured{m.error ? ", or the API is unreachable" : ""}. The panel stays dark rather than guess.</Offline>
      ) : m.isError ? (
        <p className="note bad">{(m.error as Error).message}</p>
      ) : res && res.status === "ok" ? (
        <>
          <p className="t-muted">Agreement: {Object.entries(counts ?? {}).map(([k, v]) => `${v} ${k}`).join(" · ")}</p>
          <div className="cons">
            {res.answers.map((a) => (
              <article key={a.provider + a.model} className="cons-c">
                <header><b>{a.provider}</b><span className={`mono st-${a.stance}`}>{a.stance} · {a.confidence}</span></header>
                <ul>{a.thesis.map((t, i) => <li key={i}>{t}</li>)}</ul>
                <p className="t-muted">Risks: {a.risks.join("; ")}</p>
                <p className="t-muted">Invalidation: {a.invalidation}</p>
              </article>
            ))}
          </div>
        </>
      ) : (
        <button className="btn" onClick={() => m.mutate()} disabled={m.isPending || sizeUsd <= 0}>{m.isPending ? "Asking the panel…" : "Ask the panel"}</button>
      )}
    </Section>
  );
}

function RiskColumn({ q, margin, base, side, index }: { q: TicketQuote | null; margin: number; base: string; side: Side; index: number }) {
  return (
    <Section n="3" title="Risk" id="risk-h" aside={<span>computed in your browser</span>}>
      {!q ? (
        <p className="body-s">Needs a live index price and a margin amount.</p>
      ) : (
        <>
          <div className="risk-nums">
            <div>
              <span className="lbl">To liquidation</span>
              <b className={`risk-big ${q.liqDistancePct === null ? "" : q.liqDistancePct < 5 ? "t-bad" : q.liqDistancePct < 15 ? "t-warn" : ""}`}>{q.liqDistancePct === null ? "n/a" : <>{q.liqDistancePct.toFixed(2)}<small>%</small></>}</b>
            </div>
            <div><span className="lbl">Most you can lose</span><b className="risk-big">{fmtUsd(margin)}</b></div>
          </div>
          <LiqBar q={q} side={side} index={index} />
          <SpecSheet>
            {q.liqDistancePct !== null && <Spec k={`A ${q.liqDistancePct.toFixed(2)}% move ${side === "long" ? "down" : "up"} in ${base}`} v="liquidates" tone="bad" />}
            <Spec k="Maintenance margin" v={`${(q.mmr * 100).toFixed(1)}% of notional`} />
            <Spec k="Profit cap" v={`${fmtUsd(q.maxGain)} max gain`} />
            <Spec k="Math" v="same formulas as the engine" />
          </SpecSheet>
        </>
      )}
    </Section>
  );
}

function FreeBal() {
  const a = useAccountData();
  if (!a.signedIn) return <span className="tf-aux">from your Barrow balance</span>;
  return <span className="tf-aux">free <span className="mono">{a.data ? usdg(a.data.balance) : "…"}</span> USDG</span>;
}

/** Post to Gang, the submit button, and the server's answer, inline. Sits inside the purple submit block. */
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
  const blocked = state === "GATED" ? "Gated: no feed" : state === "CLOSE_ONLY" ? "Close-only: no new risk" : state === "HALTED" ? "Halted" : null;
  const can = signedIn && !blocked && !rejected && Number.isFinite(n) && n > 0 && !lacking && !order.isPending;
  const submit = () => order.mutate({ marketId, side, marginUsd: margin, leverage: spot ? 1 : leverage, ...(spot ? { spot: true } : {}), ...(postIt && gangId ? { postToGangId: gangId } : {}) });
  return (
    <>
      <div className="postg">
        <label className="toggle">
          <input type="checkbox" checked={postIt} disabled={!signedIn || !list.length} onChange={(e) => setPostIt(e.target.checked)} />
          <span className="toggle-box" aria-hidden="true" />
          <span><b>Post to Gang</b><small>{spot ? "Your buy becomes a live call with 3:00 on the clock" : "Turns this trade into a live call with 3:00 on the clock"}</small></span>
        </label>
        {postIt && (
          <div className="postg-pick" role="radiogroup" aria-label="Gang to post to">
            {list.slice(0, 8).map((g) => (
              <button key={g.id} type="button" role="radio" aria-checked={gangId === g.id} className={`postg-g ${gangId === g.id ? "on" : ""}`} onClick={() => setGangId(g.id)}>{g.name}</button>
            ))}
          </div>
        )}
        {signedIn && !gangs.isLoading && !gangs.isError && !list.length && <p className="postg-none">No Gangs to post to. <Link className="xlink" href="/gangs/new">Open one</Link>.</p>}
      </div>
      {!signedIn ? <SignInKey block label="Sign in to trade" onBrand />
        : blocked ? <button className="btn btn-onbrand btn-block btn-lg" disabled>{blocked}</button>
        : (
          <button className={`btn btn-onbrand btn-block btn-lg key-fire ${spot || side === "long" ? "fire-l" : "fire-s"}`} disabled={!can} onClick={submit}>
            {order.isPending ? "Sending to the book…" : lacking ? "Not enough free balance" : spot ? `Buy ${marketId.split("-")[0]} · $${margin || "0"}` : `${side === "long" ? "Long" : "Short"} ${marketId} · ${leverage}×`}
          </button>
        )}
      {order.error && <p className="note bad" role="alert">{orderError(order.error)}</p>}
      {lacking && <p className="postg-none"><Link className="xlink" href="/portfolio">Deposit USDG</Link> to trade this size.</p>}
    </>
  );
}
