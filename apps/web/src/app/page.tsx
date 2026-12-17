import Link from "next/link";
import { params } from "@squawk/config";
import { Intro } from "@/components/Intro";
import { Monitor, Rundown } from "@/components/Markets";
import { GangList } from "@/components/Gangs";
import { CallsFeed } from "@/components/CallsFeed";
import { Grille } from "@/components/Mark";
import { Section } from "@/components/ui";

const W = params.copyWindowSec.value;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function RunOfShow() {
  const ticks = Array.from({ length: W / 15 + 1 }, (_, i) => i * 15);
  const cues = [
    { at: 0, code: "T+0:00", h: "Someone trades", p: "A member opens a position from their Squawk balance and ticks Post to Gang." },
    { at: 0, code: "T+0:00", h: "The call posts", p: "The fill and the call are recorded together on the ledger. Chat can never fake one." },
    { at: W / 2, code: `0:00–${mmss(W)}`, h: "Copy or fade", p: `You act at the price now, at your size, from $${params.minCopyUsd.value} up.` },
    { at: W, code: `T+${mmss(W)}`, h: "Window shuts", p: "The caller earns 45% of each copy fee, released to their balance after a 24 h hold." },
  ];
  return (
    <section className="ros" aria-labelledby="ros-h">
      <div className="ros-head">
        <h2 id="ros-h" className="ros-title">Run of show<span>One call, {mmss(W)} on the clock.</span></h2>
        <p className="stageln"><span className="stageln-tag">LIVE</span><span>Custodial: deposits sit in Squawk&apos;s company wallet, trades settle on its books at the index.</span><Link className="xlink" href="/proof">Proof of reserves</Link></p>
      </div>
      <div className="ros-ruler" aria-hidden="true">
        {ticks.map((t) => <i key={t} className={t % 60 === 0 ? "maj" : ""} style={{ left: `${(t / W) * 100}%` }}>{t % 60 === 0 ? <span className="mono">{mmss(t)}</span> : null}</i>)}
        <span className="ros-window" />
      </div>
      <ol className="ros-cues">
        {cues.map((c, i) => (
          <li key={i}>
            <span className="mono ros-code">{c.code}</span>
            <b>{c.h}</b>
            <p>{c.p}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function FloorPage() {
  return (
    <>
      <Intro />
      <Monitor />
      <div className="floor-g">
        <Section n="A" title="Rundown" aside={<span className="mono">All markets · Chainlink index prices</span>} className="fl-rundown">
          <Rundown />
        </Section>
        <div className="fl-side">
          <Section n="B" title="Cue" aside={<span className="mono">All public Gangs</span>}>
            <CallsFeed />
          </Section>
          <Section n="C" title="Channels" aside={<Link className="xlink" href="/gangs/new">Open a room</Link>}>
            <GangList limit={6} />
          </Section>
          <section className="liveslot" aria-label="Live streams">
            <Grille className="liveslot-g" cols={30} rows={9} gap={9} r={1.3} />
            <div className="liveslot-in">
              <span className="lbl">D · Live</span>
              <b>Nobody&apos;s on air yet.</b>
              <p>Streams arrive after legal sign-off. A streamer&apos;s calls ride the video as lower-thirds, driven by the ledger, not the picture.</p>
              <Link className="xlink" href="/live">Channel 05</Link>
            </div>
          </section>
        </div>
      </div>
      <RunOfShow />
    </>
  );
}
