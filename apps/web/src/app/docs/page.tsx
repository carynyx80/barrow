import Link from "next/link";
import type { Metadata } from "next";
import { docs } from "@/lib/docs";
import { PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Docs" };
export default function DocsIndex() {
  return (
    <>
      <PageHead kicker="Manual" title="Docs" sub="How Squawk works, what it trusts, and what can go wrong. Plain language, no promises." />
      <div className="doc-cards">
        {docs.map((d) => <Link key={d.slug} href={`/docs/${d.slug}`} className="doc-card"><b>{d.title}</b><small>{d.blurb}</small></Link>)}
      </div>
    </>
  );
}
