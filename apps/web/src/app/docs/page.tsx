import Link from "next/link";
import type { Metadata } from "next";
import { docs } from "@/lib/docs";
import { PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Docs" };
export default function DocsIndex() {
  return (
    <div className="wrap">
      <PageHead ch="10" kicker="The manual" title="Docs" sub="How Squawk works, what it trusts, and what can go wrong. Plain language, no promises." />
      <ol className="contents">
        {docs.map((d, i) => (
          <li key={d.slug}>
            <Link href={`/docs/${d.slug}`}>
              <span className="contents-n" aria-hidden="true">{i + 1}</span>
              <span className="contents-t">{d.title}</span>
              <span className="contents-b">{d.blurb}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
