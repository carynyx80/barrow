import Link from "next/link";
import type { Metadata } from "next";
import { DialBand, GangList } from "@/components/Gangs";
import { CallsFeed } from "@/components/CallsFeed";
import { PageHead, Section } from "@/components/ui";

export const metadata: Metadata = { title: "Gangs" };

export default function GangsPage() {
  return (
    <>
      <PageHead ch="04" kicker="Rooms" title="Gangs" sub="Rooms where every member trade posts a live call. Chat is talk; calls come only from chain events, so nobody can fake one in the chat."
        right={<Link className="key key-pink key-sm" href="/gangs/new">Open a room</Link>} />
      <DialBand />
      <div className="pg-g g-84">
        <Section n="A" title="On the dial" aside={<span className="mono">Public rooms</span>}><GangList /></Section>
        <Section n="B" title="Cue" aside={<span className="mono">All rooms</span>}><CallsFeed /></Section>
      </div>
    </>
  );
}
