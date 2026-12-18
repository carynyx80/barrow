import Link from "next/link";
import type { Metadata } from "next";
import { GangList, GangStats } from "@/components/Gangs";
import { CallsFeed } from "@/components/CallsFeed";
import { PageHead, Section } from "@/components/ui";

export const metadata: Metadata = { title: "Gangs" };

export default function GangsPage() {
  return (
    <div className="wrap">
      <PageHead ch="04" kicker="Rooms" title="Gangs" sub="Rooms where every member trade posts a live call. Chat is talk; calls come only from fills on the ledger, so nobody can fake one in the chat."
        right={<Link className="btn btn-primary btn-sm" href="/gangs/new">Open a room</Link>} />
      <GangStats />
      <div className="cols cols-7-5">
        <Section n="1" title="Rooms" id="rooms-h" aside={<span>Public rooms</span>}><GangList /></Section>
        <Section n="2" title="Open calls" id="calls-h" aside={<span>All rooms</span>}><CallsFeed /></Section>
      </div>
    </div>
  );
}
