import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { docBySlug, docs } from "@/lib/docs";
import { DocNav } from "@/components/DocNav";
import { DocToc } from "@/components/DocToc";
import { PageHead } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: docBySlug(slug)?.title ?? "Docs" };
}
export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = docBySlug(slug);
  if (!d) notFound();
  const idx = docs.findIndex((x) => x.slug === d.slug);
  const nxt = docs[idx + 1];
  return (
    <div className="doc-grid">
      <DocNav active={d.slug} />
      <article className="doc">
        <PageHead ch="10" kicker={`Docs · ${d.slug}`} title={d.title} sub={d.blurb} />
        <div className="doc-body">{d.body}</div>
        <p className="doc-end mono">END OF {d.slug.toUpperCase()} · {String(docs.findIndex((x) => x.slug === d.slug) + 1).padStart(2, "0")}/{String(docs.length).padStart(2, "0")}</p>
      </article>
      <DocToc ch={String(idx + 1).padStart(2, "0")} next={nxt ? { slug: nxt.slug, title: nxt.title, n: String(idx + 2).padStart(2, "0") } : undefined} />
    </div>
  );
}
