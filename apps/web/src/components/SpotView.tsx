"use client";
import Link from "next/link";
import { useState } from "react";
import { markets as cfgMarkets, type MarketEntry } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { feeBpsFor } from "@/lib/perps";
import { fmtAge, fmtPct, fmtPrice } from "@/lib/format";
import { usdg, useAccountData } from "@/lib/account";
import { FeedAge, Lbl, Spec, SpecSheet, StateTag } from "./hw";
import { OpenPositions } from "./Positions";
import { Submit } from "./TradeView";
import { Offline, PageHead, Section, Unaudited } from "./ui";

const spotList = cfgMarkets.filter((m) => !!m.feedId);

/** Signal path: your balance → Squawk's book at the index → back to your balance. Lit end to end when the market is open. */
function SignalPath({ m, index, open, amt }: { m: MarketEntry; index: string | null; open: boolean; amt: string }) {
  const qty = index && Number(amt) > 0 ? Number(amt) / Number(index) : null;
  return (
    <figure className="sigpath sigpath-3" aria-label={`Route: your USDG balance, Squawk book at the ${m.base} index price, back to your balance as a synthetic ${m.base} holding`}>
      <div className="sp-node on"><i className="sp-jack" /><b>Your balance</b><small className="mono">{Number(amt) > 0 ? `${usdg(amt)} USDG out` : "USDG out"}</small></div>
      <span className={`sp-cable ${open ? "on" : ""}`} aria-hidden="true" />
      <div className={`sp-node ${open ? "on sp-book" : "sp-dead"}`}>
        <i className="sp-jack" /><b>Squawk book</b>
        <small className="mono">{index ? `${m.base} index ${fmtPrice(index, { max: 4 })}` : "no index read"}</small>
      </div>
      <span className={`sp-cable ${open ? "on" : ""}`} aria-hidden="true" />
      <div className={`sp-node ${open ? "on" : ""}`}><i className="sp-jack" /><b>Your balance</b><small className="mono">{qty ? `≈ ${qty.toPrecision(5)} ${m.base} exposure` : `${m.base} exposure in`}</small></div>
      <figcaption className="mono">Synthetic: Squawk records the holding on its books at the Chainlink index. It settles in USDG; you don&apos;t own the token.</figcaption>
    </figure>
  );
}

export function SpotView() {
  const mk = useMarkets();
  const acct = useAccountData();
  const [sel, setSel] = useState<MarketEntry>(spotList[0]);
  const [amt, setAmt] = useState("100");
  const live = mk.data?.markets.find((m) => m.id === sel.id);
  const open = live?.state === "OPEN";
  const fee = feeBpsFor(sel.kind);
  const n = Number(amt);
  const qty = live?.index && n > 0 ? n / Number(live.index) : null;

  return (
    <>
      <PageHead ch="02" kicker="Spot · synthetic" title="Spot" sub="Buy exposure to a market at its live Chainlink index, 1× with no liquidation. It settles in USDG on Squawk's books. You don't own the token." right={<><span className="eqtag eqtag-pink">SYNTHETIC · SETTLES IN USDG</span><Unaudited /></>} />
      <div className="pg-g g-48">
        <section className="swap" aria-label="Spot ticket">
          <div className="ticket-h"><Lbl>Spot ticket</Lbl><span className="mono">1× · NO LIQUIDATION</span></div>
          <div className="swap-leg">
            <div className="mfield-h"><label htmlFor="spend"><Lbl>Spend</Lbl></label><span className="mono">{acct.signedIn ? `free ${acct.data ? usdg(acct.data.balance) : "…"} USDG` : "from your Squawk balance"}</span></div>
            <div className="swap-row">
              <span className="mfield-cur" aria-hidden="true">$</span>
              <input id="spend" className="mfield-in" placeholder="0" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
              <span className="tokkey tokkey-static">USDG</span>
            </div>
          </div>
          <div className="swap-leg">
            <div className="mfield-h"><Lbl>Get exposure to</Lbl><span className="mono">{sel.label}</span></div>
            <div className="swap-row">
              <span className="mfield-in swap-out" aria-live="polite">{qty ? qty.toPrecision(6) : "—"}</span>
              <span className="tokkey tokkey-static">{sel.base}</span>
            </div>
            <p className="swap-sub mono">{live?.index ? `at index ${fmtPrice(live.index, { max: 4 })} · ` : ""}<FeedAgeInline age={live?.ageSec} /></p>
          </div>
          <p className="spot-synth" role="note"><b>Synthetic</b> — settles in USDG, you don&apos;t own the token.</p>
          <SpecSheet>
            <Spec k="Price" v="Chainlink index, never a pool" />
            <Spec k={`Fee · ${fee} bps`} v={n > 0 ? `${usdg((n * fee) / 10_000, 4)} USDG` : "—"} />
            <Spec k="Leverage" v="1×, no liquidation" />
            <Spec k="State" v={<StateTag state={live?.state ?? null} reason={live?.stateReason} />} />
          </SpecSheet>
          <Submit spot marketId={sel.id} side="long" margin={amt} leverage={1} state={live?.state ?? null} rejected={null} />
        </section>

        <div className="patch">
          <Section n="A" title="Patch bay" aside={<span className="mono">{spotList.length} markets with a verified feed</span>}>
            {mk.isError && <div style={{ paddingTop: 12 }}><Offline what="API offline">No live index, so the book cannot price a buy.</Offline></div>}
            <SignalPath m={sel} index={live?.index ?? null} open={open} amt={amt} />
            <div className="jackrow" role="group" aria-label="Market">
              <span className="lbl jackrow-l">Into</span>
              <div className="jacks">
                {spotList.map((m) => {
                  const st = mk.data?.markets.find((x) => x.id === m.id)?.state;
                  return (
                    <button key={m.id} className={`jack ${sel.id === m.id ? "on" : ""} ${st && st !== "OPEN" ? "used" : ""}`} aria-pressed={sel.id === m.id} onClick={() => setSel(m)} title={`${m.label}${st ? ` · ${st}` : ""}`}>
                      <i aria-hidden="true" /><span>{m.base}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="muted-sm patch-note">Dimmed jacks are close-only right now (stock feeds follow market hours). Every price is read from Chainlink; see <Link className="xlink" href="/proof">Proof</Link>.</p>
          </Section>
        </div>
      </div>

      <Section n="B" title="Your spot holdings" aside={<span className="mono">sell any time at the index</span>}>
        <OpenPositions spot />
      </Section>

      <Section n="C" title="Markets on the book" aside={<span className="mono">{mk.isError ? "API offline" : "live index reads"}</span>}>
        <div className="tbl-wrap" tabIndex={0}>
          <table className="tbl">
            <caption className="sr-only">Markets available as synthetic spot</caption>
            <thead><tr><th scope="col">Market</th><th scope="col" className="r">Index</th><th scope="col" className="r">24h</th><th scope="col">Feed age</th><th scope="col">State</th></tr></thead>
            <tbody>
              {spotList.map((m) => {
                const l = mk.data?.markets.find((x) => x.id === m.id);
                const ch = l?.change24h != null ? Number(l.change24h) : null;
                return (
                  <tr key={m.id} className={sel.id === m.id ? "hit" : ""}>
                    <td><button className="linkbtn spot-pick" onClick={() => setSel(m)}><b>{m.base}</b></button> <span className="t-muted">{m.label}</span></td>
                    <td className="r mono">{l?.index ? fmtPrice(l.index, { max: 4 }) : "—"}</td>
                    <td className={`r mono ${ch === null ? "t-muted" : ch >= 0 ? "t-ok" : "t-bad"}`}>{ch === null ? "—" : fmtPct(ch)}</td>
                    <td><FeedAge age={l?.ageSec} /></td>
                    <td><StateTag state={l?.state ?? null} reason={l?.stateReason} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

function FeedAgeInline({ age }: { age: number | null | undefined }) {
  return <>{age === null || age === undefined ? "no read" : `feed ${fmtAge(age)} old`}</>;
}
