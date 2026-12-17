import Link from "next/link";
import { brand } from "@squawk/config";
import { Intro } from "@/components/Intro";
import { MarketGrid } from "@/components/Markets";
import { GangList } from "@/components/Gangs";
import { CallsFeed } from "@/components/CallsFeed";
import { Reveal } from "@/components/Reveal";
import { Grille } from "@/components/Mark";
import { Section } from "@/components/ui";

export default function FloorPage() {
  return (
    <>
      <Intro />
      <section className="hero">
        <div>
          <span className="kicker"><span className="tally-dot" />The floor</span>
          <h1>{"Hear the call.\nMake the trade."}</h1>
          <p className="sub">Gangs are rooms where every member trade becomes a live call. Copy it or fade it inside three minutes, from an account only you control, on Robinhood Chain.</p>
          <div className="chips-row">
            <span className="chip"><i />Self-custodial account</span>
            <span className="chip"><i />3:00 copy window, enforced on-chain</span>
            <span className="chip"><i />Index prices from on-chain feeds</span>
          </div>
        </div>
        <div className="hero-r" aria-hidden="true">
          <Grille className="hero-grille" cols={24} rows={8} gap={15} r={2.1} lit={[58, 59, 83, 106, 107, 108, 131, 154]} />
        </div>
      </section>

      <div className="floor-grid">
        <Section title="Live calls" aside={<span>All public Gangs</span>}>
          <CallsFeed />
        </Section>
        <Section title="Gangs" aside={<Link className="xlink" href="/gangs/new">Start one</Link>}>
          <GangList limit={6} />
        </Section>
      </div>

      <Section title="Markets" aside={<span>Index prices · read live on-chain</span>}>
        <MarketGrid />
      </Section>

      <Section title="On air">
        <div className="streams-strip">
          <span className="onair big">OFF AIR</span>
          <div>
            <b>Nobody&apos;s on air yet.</b>
            <p>Live trading streams arrive in stage 2. Every call a streamer posts will ride on the video as a lower-third you can copy or fade, driven by chain events rather than the video feed.</p>
          </div>
          <Grille className="grille-bg" cols={16} rows={6} gap={12} />
        </div>
      </Section>

      <Reveal text={"The call, the trade and the receipt\nlive on the same chain."} pink={["same", "chain"]} />

      <ol className="how" aria-label="How a call works">
        <li><b>Someone trades</b><small>A member swaps or opens a position from their own account.</small></li>
        <li><b>The call posts</b><small>The same transaction emits the call. Chat can never fake one.</small></li>
        <li><b>Copy or fade</b><small>You act at the price now, at your size, from $10 up, inside 3:00.</small></li>
        <li><b>The caller earns</b><small>A share of the copy fee is paid by the contract, on-chain.</small></li>
      </ol>
      <p className="muted-sm" style={{ marginTop: 24 }}>{brand.taglineAlts[1]} Contracts are not deployed yet, so no trade can execute today. <Link className="xlink" href="/proof">See what is verified</Link>.</p>
    </>
  );
}
