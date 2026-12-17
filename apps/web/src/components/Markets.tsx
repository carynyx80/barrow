"use client";
import Link from "next/link";
import { useMemo, useRef } from "react";
import { markets as cfg, feedById, marketById } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { fmtAge, fmtPct, fmtPrice } from "@/lib/format";
import type { Market } from "@/lib/api";
import { FeedAge, Lbl, Roll, StateTag, Vu } from "./hw";
import { Scope, roundsOf, useCandles } from "./Scope";
import { Skel } from "./ui";

/** Splits a formatted price into its whole part and its decimals, so the decimals can sit smaller. */
export function splitPx(v: string | number | null | undefined, max?: number) {
  const s = fmtPrice(v, max !== undefined ? { max } : {});
  const i = s.indexOf(".");
  return i < 0 ? { whole: s, dec: "" } : { whole: s.slice(0, i), dec: s.slice(i) };
}

function BigPrice({ value, className }: { value: string | null | undefined; className?: string }) {
  const { whole, dec } = splitPx(value);
  return (
    <span className={`bigpx ${className ?? ""}`}>
      <Roll value={whole} className="bigpx-w" />
      {dec && <Roll value={dec} className="bigpx-d" />}
    </span>
  );
}

function MonitorUnit({ id, m, loading, err, size }: { id: string; m?: Market; loading: boolean; err: boolean; size: "xl" | "md" }) {
  const c = marketById(id)!;
  const feed = c.feedId ? feedById(c.feedId) : undefined;
  const q = useCandles(id, "5m", !!c.feedId);
  const rounds = useMemo(() => roundsOf(q.data?.candles), [q.data]);
  const values = useMemo(() => rounds.map((r) => r[1]), [rounds]);
  const times = useMemo(() => rounds.map((r) => r[0]), [rounds]);
  const ch = m?.change24h != null ? Number(m.change24h) : null;
  const glass = useRef<HTMLDivElement>(null);
  const hi = values.length ? Math.max(...values) : null, lo = values.length ? Math.min(...values) : null;
  const lastT = times.length ? new Date(times[times.length - 1] * 1000).toISOString().slice(11, 16) : null;
  // One cursor-lit glass light, on the headline monitor only.
  const onMove = size === "xl" ? (e: React.PointerEvent<HTMLDivElement>) => {
    const el = glass.current; if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`); el.style.setProperty("--my", `${e.clientY - r.top}px`);
  } : undefined;
  return (
    <div className={`mon mon-${size}`} ref={glass} onPointerMove={onMove}>
      <div className="mon-k">
        <span className="mon-sym">{c.base}<span className="mon-q">/USD</span></span>
        <Lbl>{feed ? `Chainlink ${feed.description}` : "No verified feed"}</Lbl>
        <span className="mon-trig mono" aria-hidden="true">
          <i className={values.length > 1 ? "on" : ""} />TRIG {values.length > 1 ? "AUTO" : "WAIT"} · 5M/ROUND{size === "xl" && values.length > 1 ? ` · ${values.length} STORED` : ""}
        </span>
      </div>
      <div className="mon-band">
        <Scope values={values} times={times} fmt={(v) => fmtPrice(v)} className="mon-scope" sweepMs={size === "xl" ? 6400 : 8200}
          label={values.length ? `${id} index trace, ${values.length} stored five-minute rounds` : `${id} index trace: no stored rounds`} />
      </div>
      <div className="mon-read">
        <Link href={`/trade/${id}`} className="mon-px" aria-label={`${id} index ${m?.index ? fmtPrice(m.index) : "unavailable"}. Open the ${id} ticket`}>
          {loading ? <Skel w={size === "xl" ? 520 : 220} h={size === "xl" ? 150 : 64} /> : m?.index ? <BigPrice value={m.index} /> : <span className="bigpx bigpx-none">{err ? "NO SIGNAL" : "NO READ"}</span>}
        </Link>
        {size === "xl" && (
          <dl className="mon-stack">
            <div><dt>HI</dt><dd className="mono">{hi !== null ? fmtPrice(hi) : "—"}</dd></div>
            <div><dt>LO</dt><dd className="mono">{lo !== null ? fmtPrice(lo) : "—"}</dd></div>
            <div><dt>RANGE</dt><dd className="mono">{hi !== null && lo ? `${(((hi - lo) / lo) * 100).toFixed(2)}%` : "—"}</dd></div>
            <div><dt>LAST ROUND</dt><dd className="mono">{lastT ? `${lastT} UTC` : "—"}</dd></div>
          </dl>
        )}
      </div>
      <div className="mon-row">
        <span className="mon-cell">
          <Lbl>24h</Lbl>
          <span className={`mono ${ch === null ? "t-muted" : ch >= 0 ? "t-ok" : "t-bad"}`}>{ch === null ? "—" : fmtPct(ch)}</span>
          <Vu pct={ch} segs={size === "xl" ? 14 : 8} label={`${c.base} 24 hour move`} />
        </span>
        <span className="mon-cell"><Lbl>Feed</Lbl><FeedAge age={m?.ageSec} /></span>
        {size === "xl" && <span className="mon-cell"><Lbl>Rounds</Lbl><span className="mono">{q.isError ? "offline" : values.length ? `${values.length} stored` : "none yet"}</span></span>}
        <span className="mon-cell"><StateTag state={m?.state ?? (c.feedId ? null : "GATED")} reason={m?.stateReason} /></span>
      </div>
    </div>
  );
}

// Median gap between on-chain rounds per feed, measured over 7 days of rounds (docs/verification.json, check V10).
const MEDIAN_GAP_SEC: Record<string, number> = {
  "BTC/USD": 1591, "ETH/USD": 1651, "TSLA/USD": 1321, "NVDA/USD": 870, "AAPL/USD": 3542, "SPY/USD": 12502,
  "QQQ/USD": 4681, "COIN/USD": 960, "MSTR/USD": 600, "SLV/USD": 2010, "USO/USD": 4651,
};

/** Feed heartbeat: one LED per feed that dims as its latest round ages, and the next round estimated from the measured gap. */
function Heartbeat({ markets, err }: { markets: Market[]; err: boolean }) {
  const rows = cfg.filter((c) => c.feedId);
  return (
    <section className="hb" aria-labelledby="hb-h">
      <div className="hb-h"><h2 id="hb-h" className="lbl">Feed heartbeat</h2><span className="mono">AGE · NEXT ≈</span></div>
      <ul className="hb-l">
        {rows.map((c) => {
          const m = markets.find((x) => x.id === c.id);
          const f = feedById(c.feedId!);
          const age = m?.ageSec ?? null;
          const max = f?.maxAgeOpenSec ?? 7200;
          const lvl = age === null ? 0 : Math.max(0.08, 1 - age / max);
          const gap = MEDIAN_GAP_SEC[c.feedId!];
          const closed = m?.state && m.state !== "OPEN";
          const next = age === null || !gap ? "—" : closed ? "market hours" : age < gap ? `≈ ${fmtAge(gap - age)}` : "due";
          return (
            <li key={c.id} className={age === null ? "off" : ""}>
              <i className="hb-led" style={{ ["--lvl" as string]: lvl.toFixed(2) }} aria-hidden="true" />
              <span className="hb-sym">{c.base}</span>
              <span className="mono hb-age">{age === null ? (err ? "offline" : "—") : fmtAge(age)}</span>
              <span className="mono hb-next">{next}</span>
            </li>
          );
        })}
      </ul>
      <p className="hb-cap mono">LED dims as a round ages toward its max age. Next ≈ median gap over 7 days of rounds; an estimate, not a schedule.</p>
    </section>
  );
}

/** Compact one-line ETH readout for small screens. */
function Strip({ id, m }: { id: string; m?: Market }) {
  const c = marketById(id)!;
  const ch = m?.change24h != null ? Number(m.change24h) : null;
  return (
    <Link href={`/trade/${id}`} className="mon-strip">
      <span className="mon-sym">{c.base}<span className="mon-q">/USD</span></span>
      <span className="mono mon-strip-px">{m?.index ? fmtPrice(m.index) : "—"}</span>
      <span className={`mono ${ch === null ? "t-muted" : ch >= 0 ? "t-ok" : "t-bad"}`}>{ch === null ? "—" : fmtPct(ch)}</span>
      <FeedAge age={m?.ageSec ?? null} />
    </Link>
  );
}

/** The floor's on-air monitor: BTC as the headline readout, ETH beside it, and the feed heartbeat. */
export function Monitor() {
  const { data, isLoading, isError } = useMarkets();
  const by = (id: string) => data?.markets.find((m) => m.id === id);
  return (
    <section className="monitor" aria-label="Index monitor">
      <h1 className="sr-only">Squawk floor: live index monitor, rundown and calls</h1>
      <p className="vtag" aria-hidden="true">Hear the call · Make the trade</p>
      <MonitorUnit id="BTC-USD" m={by("BTC-USD")} loading={isLoading} err={isError} size="xl" />
      <div className="mon-side">
        <MonitorUnit id="ETH-USD" m={by("ETH-USD")} loading={isLoading} err={isError} size="md" />
        <Strip id="ETH-USD" m={by("ETH-USD")} />
        <Heartbeat markets={data?.markets ?? []} err={isError} />
      </div>
    </section>
  );
}

/** The rundown: every market as a row on the sheet. */
export function Rundown({ limit }: { limit?: number }) {
  const { data, isLoading, isError, refetch } = useMarkets();
  const live = data?.markets ?? [];
  const rows = cfg.map((c, i) => ({ c, m: live.find((x) => x.id === c.id), i }));
  const show = limit ? rows.slice(0, limit) : rows;
  return (
    <div className="rundown-wrap">
      {isError && (
        <p className="rundown-off mono" role="status">
          <span className="eqtag eqtag-bad">NO SIGNAL</span> API offline. Market names only; no number is shown rather than a stale one.
          <button className="linkbtn" onClick={() => void refetch()}>Retry</button>
        </p>
      )}
      <table className="rundown">
        <caption className="sr-only">Markets, index prices from on-chain feeds</caption>
        <thead>
          <tr><th scope="col" className="c-ch">CH</th><th scope="col">Market</th><th scope="col" className="r">Index</th><th scope="col" className="c-24">24h</th><th scope="col" className="c-feed">Feed</th><th scope="col" className="c-st">State</th></tr>
        </thead>
        <tbody>
          {show.map(({ c, m, i }) => {
            const ch = m?.change24h != null ? Number(m.change24h) : null;
            const { whole, dec } = splitPx(m?.index);
            return (
              <tr key={c.id} style={{ ["--i" as string]: i }} className={m?.state && m.state !== "OPEN" ? "dim" : ""}>
                <td className="c-ch mono">{String(i + 1).padStart(2, "0")}</td>
                <td className="c-mkt">
                  <Link href={`/trade/${c.id}`} className="rd-link"><b>{c.base}</b><span>{c.label}</span></Link>
                </td>
                <td className="r c-px">
                  {isLoading ? <Skel w={110} h={22} /> : m?.index ? <span className="rd-px"><Roll value={whole} />{dec && <Roll value={dec} className="rd-dec" />}</span> : <span className="rd-none mono">{c.feedId ? "no read" : "no feed"}</span>}
                </td>
                <td className="c-24">
                  <span className={`mono rd-ch ${ch === null ? "t-muted" : ch >= 0 ? "t-ok" : "t-bad"}`}>{ch === null ? "—" : fmtPct(ch)}</span>
                  <Vu pct={ch} segs={10} full={8} label={`${c.base} 24 hour move`} />
                </td>
                <td className="c-feed"><FeedAge age={m?.ageSec ?? null} /></td>
                <td className="c-st"><StateTag state={m?.state ?? (c.feedId ? null : "GATED")} reason={m?.stateReason ?? (c.feedId ? null : "No verified feed")} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="rundown-cap mono">Index = Chainlink answer read on Robinhood Chain. Feed dot dims with age; hollow past 2 h, when a market goes close-only. {live.length ? `Oldest read ${fmtAge(Math.max(...live.map((m) => m.ageSec ?? 0)))}.` : ""}</p>
    </div>
  );
}
