import Link from "next/link";
import type { Metadata } from "next";
import { docs } from "@/lib/docs";
import { PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Docs" };
export default function DocsIndex() {
  return (
    <>
      <PageHead ch="10" kicker="Manual" title="Docs" sub="How Squawk works, what it trusts, and what can go wrong. Plain language, no promises." />
      <div className="doc-index">
        {docs.map((d, i) => (
          <Link key={d.slug} href={`/docs/${d.slug}`} className="doc-row">
            <span className="mono">{String(i + 1).padStart(2, "0")}</span>
            <span><b>{d.title}</b><small>{d.blurb}</small></span>
            <span className="arr" aria-hidden="true">→</span>
          </Link>
        ))}
      </div>
    </>
  );
}
