import Link from "next/link";
import type { Metadata } from "next";
import { GangList } from "@/components/Gangs";
import { CallsFeed } from "@/components/CallsFeed";
import { PageHead, Section } from "@/components/ui";

export const metadata: Metadata = { title: "Gangs" };

export default function GangsPage() {
  return (
    <>
      <PageHead kicker="Rooms" title="Gangs" sub="Rooms where every member trade posts a live call. Chat is talk; calls come only from chain events, so nobody can fake one in the chat."
        right={<Link className="btn btn-pink" href="/gangs/new">Start a Gang</Link>} />
      <div className="floor-grid">
        <Section title="Public rooms"><GangList /></Section>
        <Section title="Open calls" aside={<span>All rooms</span>}><CallsFeed /></Section>
      </div>
    </>
  );
}
