import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { docBySlug, docs } from "@/lib/docs";
import { DocNav } from "@/components/DocNav";
import { DocToc } from "@/components/DocToc";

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
    <div className="wrap doc-grid">
      <DocNav active={d.slug} />
      <article className="doc">
        <header className="doc-head">
          <p className="head-k"><Link className="head-ch" href="/docs">Docs</Link><span className="kicker">Chapter {idx + 1} of {docs.length}</span></p>
          <h1 className="doc-t">{d.title}</h1>
          <p className="doc-dek">{d.blurb}</p>
        </header>
        <div className="doc-body">{d.body}</div>
        <p className="doc-end">End of chapter {idx + 1}.{nxt ? <> Next: <Link className="xlink" href={`/docs/${nxt.slug}`}>{nxt.title}</Link></> : null}</p>
      </article>
      <DocToc ch={String(idx + 1)} next={nxt ? { slug: nxt.slug, title: nxt.title, n: String(idx + 2) } : undefined} />
    </div>
  );
}
