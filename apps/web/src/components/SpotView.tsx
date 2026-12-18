"use client";
import Link from "next/link";
import { useState } from "react";
import { markets as cfgMarkets, type MarketEntry } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { feeBpsFor } from "@/lib/perps";
import { fmtAge, fmtPrice } from "@/lib/format";
import { usdg, useAccountData } from "@/lib/account";
import { Change, FeedAge, Spec, SpecSheet, StateTag, Tick } from "./hw";
import { OpenPositions } from "./Positions";
import { Submit } from "./TradeView";
import { Custodial, Offline, PageHead, Section } from "./ui";

const spotList = cfgMarkets.filter((m) => !!m.feedId);

export function SpotView() {
  const mk = useMarkets();
  const acct = useAccountData();
  const [sel, setSel] = useState<MarketEntry>(spotList[0]);
  const [amt, setAmt] = useState("100");
  const live = mk.data?.markets.find((m) => m.id === sel.id);
  const fee = feeBpsFor(sel.kind);
  const n = Number(amt);
  const qty = live?.index && n > 0 ? n / Number(live.index) : null;

  return (
    <div className="wrap">
      <PageHead ch="03" kicker="Spot · synthetic" title="Spot" sub="Buy exposure to a market at its live Chainlink index, 1× with no liquidation. It settles in USDG on Barrow's books. You don't own the token."
        right={<><span className="tag tag-brand">Synthetic · settles in USDG</span><Custodial /></>} />
      <div className="cols cols-5-7 spot-g">
        <section className="ticket" id="spot-ticket" aria-labelledby="spot-h">
          <div className="ticket-h"><h2 id="spot-h">Spot ticket</h2><span className="mono">1× · no liquidation</span></div>
          <div className="tf">
            <div className="tf-head"><label htmlFor="spend" className="tf-n"><span>1</span>Spend</label><span className="tf-aux">{acct.signedIn ? <>free <span className="mono">{acct.data ? usdg(acct.data.balance) : "…"}</span> USDG</> : "from your Barrow balance"}</span></div>
            <div className="amt">
              <span className="amt-cur" aria-hidden="true">$</span>
              <input id="spend" className="amt-in" placeholder="0" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
              <span className="amt-u">USDG</span>
            </div>
          </div>
          <div className="tf">
            <div className="tf-head"><span className="tf-n"><span>2</span>Get exposure to</span><span className="tf-aux">{sel.label}</span></div>
            <p className="amt amt-out" aria-live="polite"><span className="amt-in">{qty ? qty.toPrecision(6) : "0"}</span><span className="amt-u">{sel.base}</span></p>
            <p className="cap">{live?.index ? `At index ${fmtPrice(live.index, { max: 4 })} · ` : ""}{live?.ageSec === null || live?.ageSec === undefined ? "no read" : `feed ${fmtAge(live.ageSec)} old`}</p>
          </div>
          <div className="tf">
            <h3 className="tf-n"><span>3</span>Check the figures</h3>
            <SpecSheet>
              <Spec k="Price" v="Chainlink index, never a pool" />
              <Spec k={`Fee, ${fee} bps`} v={n > 0 ? `${usdg((n * fee) / 10_000, 4)} USDG` : "0 USDG"} />
              <Spec k="Leverage" v="1×, no liquidation" />
              <Spec k="State" v={<StateTag state={live?.state ?? null} reason={live?.stateReason} />} />
            </SpecSheet>
            <p className="capline"><b>Synthetic</b>: Barrow records the holding on its books at the index. It settles in USDG; you don&apos;t own the token.</p>
          </div>
          <div className="ticket-submit">
            <Submit spot marketId={sel.id} side="long" margin={amt} leverage={1} state={live?.state ?? null} rejected={null} />
          </div>
        </section>

        <Section n="1" title="Choose a market" id="mk-h" aside={<span>{spotList.length} markets with a verified feed</span>}>
          {mk.isError && <Offline what="Offline">No live index, so the book cannot price a buy.</Offline>}
          <div className="tbl-wrap">
            <table className="tbl pick-t">
              <caption className="sr-only">Markets available as synthetic spot. Choose one to fill the ticket.</caption>
              <thead><tr><th scope="col">Market</th><th scope="col" className="r">Index</th><th scope="col" className="r">24 h</th><th scope="col" className="r c-feed">Feed age</th><th scope="col">State</th></tr></thead>
              <tbody>
                {spotList.map((m) => {
                  const l = mk.data?.markets.find((x) => x.id === m.id);
                  const ch = l?.change24h != null ? Number(l.change24h) : null;
                  const on = sel.id === m.id;
                  return (
                    <tr key={m.id} className={on ? "sel" : ""}>
                      <td><button className="pick" onClick={() => setSel(m)} aria-pressed={on}><b>{m.base}</b><span>{m.label}</span></button></td>
                      <td className="r mono">{l?.index ? <Tick value={fmtPrice(l.index, { max: 4 })} /> : "…"}</td>
                      <td className="r"><Change pct={ch} /></td>
                      <td className="r c-feed"><FeedAge age={l?.ageSec} /></td>
                      <td><StateTag state={l?.state ?? null} reason={l?.stateReason} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="cap">Stock feeds follow market hours, so those markets go close-only outside them. Every price is read from Chainlink; see <Link className="xlink" href="/proof">Proof</Link>.</p>
        </Section>
      </div>

      <Section n="2" title="Your spot holdings" id="hold-h" aside={<span>sell any time at the index</span>}>
        <OpenPositions spot />
      </Section>
    </div>
  );
}
