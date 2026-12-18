import Link from "next/link";
import { params } from "@squawk/config";
import { HouseSnapshot, IndexColumn, LeadStory, Rundown } from "@/components/Markets";
import { GangList } from "@/components/Gangs";
import { Section } from "@/components/ui";

const W = params.copyWindowSec.value;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function HowItWorks() {
  const steps = [
    { h: "Someone trades", p: "A member opens a position from their Squawk balance and ticks Post to Gang." },
    { h: "The call posts", p: "The fill and the call are recorded together on the ledger. Chat can never fake one." },
    { h: "Copy or fade", p: `For ${mmss(W)} you can act at the price now, at your size, from $${params.minCopyUsd.value} up.` },
    { h: "The window shuts", p: "The caller earns 45% of each copy fee, released to their balance after a 24 h hold." },
  ];
  return (
    <section className="how" aria-labelledby="how-h">
      <div className="how-h">
        <h2 id="how-h">How a call works</h2>
        <p>One call, {mmss(W)} on the clock. Custodial: deposits sit in Squawk&apos;s company wallet and trades settle on its books at the index. <Link className="xlink" href="/proof">Proof of reserves</Link></p>
      </div>
      <ol className="how-l">
        {steps.map((s, i) => (
          <li key={s.h}><span className="how-n" aria-hidden="true">{i + 1}</span><b>{s.h}</b><p>{s.p}</p></li>
        ))}
      </ol>
    </section>
  );
}

export default function FloorPage() {
  return (
    <div className="wrap front">
      <div className="front-lead"><LeadStory /></div>
      <aside className="front-side" aria-label="Index and house book">
        <Section n="1" title="Index" id="idx-h" aside={<Link className="xlink" href="/trade/BTC-USD">Trade</Link>}><IndexColumn /></Section>
        <Section n="2" title="House book" id="hb-h"><HouseSnapshot /></Section>
      </aside>
      <div className="front-quotes">
        <Section n="3" title="Quotes" id="q-h" aside={<span>All markets · Chainlink index prices</span>}><Rundown /></Section>
      </div>
      <aside className="front-gangs" aria-label="Gangs">
        <Section n="4" title="Gangs" id="g-h" aside={<Link className="xlink" href="/gangs/new">Open a room</Link>}>
          <GangList limit={8} />
          <div className="livenote">
            <p className="lbl">Live</p>
            <p>Nobody&apos;s streaming yet. Streams arrive after legal sign-off; a streamer&apos;s calls will ride the video, driven by the ledger. <Link className="xlink" href="/live">Live</Link></p>
          </div>
        </Section>
      </aside>
      <HowItWorks />
    </div>
  );
}
