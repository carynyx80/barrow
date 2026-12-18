"use client";
import Link from "next/link";
import { useMemo } from "react";
import { markets as cfg, feedById, marketById } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { fmtAge, fmtPrice, pair } from "@/lib/format";
import { useCandles, roundsOf } from "@/lib/candles";
import { usdg, useReserves } from "@/lib/account";
import type { Market } from "@/lib/api";
import { BigNum, Change, FeedAge, Spark, StateTag, Tick } from "./hw";
import { Offline, Skel } from "./ui";
import { useCalls, liveCalls } from "./CallsFeed";
import { GhostCard, TradeCard } from "./TradeCard";

/** One market as a headline figure: name, big serif price, change, feed age, and a line of stored rounds. */
function IndexItem({ id, m, loading, err, size }: { id: string; m?: Market; loading: boolean; err: boolean; size: "xl" | "md" }) {
  const c = marketById(id)!;
  const feed = c.feedId ? feedById(c.feedId) : undefined;
  const q = useCandles(id, "5m", !!c.feedId);
  const values = useMemo(() => roundsOf(q.data?.candles).map((r) => r[1]), [q.data]);
  const ch = m?.change24h != null ? Number(m.change24h) : null;
  return (
    <div className={`idx idx-${size}`}>
      <p className="idx-k"><span className="kicker">{c.label}</span><span className="idx-src">{feed ? `Chainlink ${feed.description}` : "No verified feed"}</span></p>
      <Link href={`/trade/${id}`} className="idx-px" aria-label={`${pair(id)} index ${m?.index ? fmtPrice(m.index) : "unavailable"}. Open the ${pair(id)} ticket`}>
        {loading ? <Skel w={size === "xl" ? 300 : 180} h={size === "xl" ? 64 : 40} /> : m?.index ? <BigNum value={m.index} /> : <span className="bignum bignum-none">{err ? "Offline" : "No read"}</span>}
      </Link>
      <p className="idx-meta">
        <Change pct={ch} />
        <span>feed <FeedAge age={m?.ageSec} /></span>
        <StateTag state={m?.state ?? (c.feedId ? null : "GATED")} reason={m?.stateReason} />
      </p>
      {size === "xl" && <Spark values={values} w={360} h={56} label={`${id} stored five-minute rounds`} />}
    </div>
  );
}

/** The right-hand column on the front page: BTC as the headline figure, ETH beneath it. */
export function IndexColumn() {
  const { data, isLoading, isError } = useMarkets();
  const by = (id: string) => data?.markets.find((m) => m.id === id);
  return (
    <div className="idxcol">
      <IndexItem id="BTC-USD" m={by("BTC-USD")} loading={isLoading} err={isError} size="xl" />
      <IndexItem id="ETH-USD" m={by("ETH-USD")} loading={isLoading} err={isError} size="md" />
    </div>
  );
}

/** House book in four lines, read live; links to the full page. */
export function HouseSnapshot() {
  const r = useReserves();
  const d = r.data;
  const res = d?.reservesUsdg != null ? Number(d.reservesUsdg) : null;
  const liab = d ? Number(d.liabilities) : null;
  const cover = res !== null && liab !== null && liab > 0 ? res / liab : null;
  return (
    <div className="snap">
      {r.isError ? <Offline what="Reserves offline">The API could not be reached, so no reserve figure is shown.</Offline> : (
        <dl className="snap-dl">
          <div><dt>Reserves</dt><dd className="mono">{r.isLoading ? <Skel w={90} /> : res === null ? "no read" : `${usdg(res, 0)} USDG`}</dd></div>
          <div><dt>Owed to users</dt><dd className="mono">{r.isLoading ? <Skel w={90} /> : liab === null ? "no read" : `${usdg(liab, 0)} USDG`}</dd></div>
          <div><dt>Coverage</dt><dd className="mono">{cover === null ? (liab === 0 && res !== null ? "no liabilities" : r.isLoading ? "…" : "no read") : `${cover.toFixed(cover >= 10 ? 0 : 2)}×`}</dd></div>
        </dl>
      )}
      <p className="snap-f"><Link className="xlink" href="/vault">House book</Link> · <Link className="xlink" href="/proof">Proof of reserves</Link></p>
    </div>
  );
}

/** The lead story: how many calls are open, the newest one as a large slip, the rest beneath. */
export function LeadStory() {
  const { data, isLoading, isError } = useCalls();
  const calls = liveCalls(data?.calls);
  const n = calls.length;
  const headline = isError ? "The call wire is offline." : isLoading ? "Reading the call wire…" : n === 0 ? "The floor is quiet. No call is open right now." : n === 1 ? "One call is open on the floor." : `${n} calls are open on the floor.`;
  return (
    <div className="lead">
      <p className="kicker">The lead · Calls</p>
      <h1 className="lead-h">{headline}</h1>
      <p className="lead-dek">Every call is a member&apos;s real trade, recorded on the ledger the moment it fills. Copy it or fade it at the live index before its three minutes run out.</p>
      {isError ? <Offline what="Calls offline">Calls can't be loaded right now. Nothing is shown rather than something made up.</Offline>
        : isLoading ? <Skel w="100%" h={220} />
        : n === 0 ? <GhostCard lead />
        : (
          <>
            <TradeCard call={calls[0]} lead />
            {n > 1 && (
              <div className="lead-more">
                <p className="lbl">Also open</p>
                <div className="cues cues-2">{calls.slice(1).map((c) => <TradeCard key={c.id} call={c} />)}</div>
              </div>
            )}
          </>
        )}
    </div>
  );
}

/** The quotes table: every market as a row. */
export function Rundown({ limit }: { limit?: number }) {
  const { data, isLoading, isError, refetch } = useMarkets();
  const live = data?.markets ?? [];
  const rows = cfg.map((c, i) => ({ c, m: live.find((x) => x.id === c.id), i }));
  const show = limit ? rows.slice(0, limit) : rows;
  return (
    <div className="rundown-wrap">
      {isError && (
        <p className="note bad" role="status">
          API offline. Market names only; no number is shown rather than a stale one. <button className="linkbtn" onClick={() => void refetch()}>Retry</button>
        </p>
      )}
      <div className="tbl-wrap">
        <table className="tbl quotes-t">
          <caption className="sr-only">Markets, index prices from on-chain feeds</caption>
          <thead>
            <tr><th scope="col">Market</th><th scope="col" className="r">Index</th><th scope="col" className="r">24 h</th><th scope="col" className="r c-feed">Feed age</th><th scope="col" className="c-st">State</th></tr>
          </thead>
          <tbody>
            {show.map(({ c, m }) => {
              const ch = m?.change24h != null ? Number(m.change24h) : null;
              return (
                <tr key={c.id} className={m?.state && m.state !== "OPEN" ? "dim" : ""}>
                  <td className="c-mkt"><Link href={`/trade/${c.id}`}><b>{c.base}</b><span>{c.label}</span></Link></td>
                  <td className="r mono c-px">{isLoading ? <Skel w={90} h={16} /> : m?.index ? <Tick value={fmtPrice(m.index)} /> : <span className="t-muted">{c.feedId ? "no read" : "no feed"}</span>}</td>
                  <td className="r"><Change pct={ch} /></td>
                  <td className="r c-feed"><FeedAge age={m?.ageSec ?? null} /></td>
                  <td className="c-st"><StateTag state={m?.state ?? (c.feedId ? null : "GATED")} reason={m?.stateReason ?? (c.feedId ? null : "No verified feed")} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="cap">Index is the Chainlink answer read on Robinhood Chain. A feed older than 2 h puts its market in close-only. {live.length ? `Oldest read ${fmtAge(Math.max(...live.map((m) => m.ageSec ?? 0)))}.` : ""}</p>
    </div>
  );
}
