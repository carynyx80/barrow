import type { Metadata } from "next";
import { NewGang } from "@/components/NewGang";
import { PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Open a room" };
export default function NewGangPage() {
  return (
    <>
      <PageHead ch="04" kicker="Rooms · new" title="Open a room" sub="Name the room. Public rooms are open to anyone signed in with a wallet. You own the room and earn the Gang share of copy fees on calls posted in it, once the contracts are live." />
      <NewGang />
    </>
  );
}
