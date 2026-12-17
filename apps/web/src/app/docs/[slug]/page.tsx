import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { docBySlug } from "@/lib/docs";
import { DocNav } from "@/components/DocNav";
import { PageHead } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: docBySlug(slug)?.title ?? "Docs" };
}
export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = docBySlug(slug);
  if (!d) notFound();
  return (
    <div className="doc-grid">
      <DocNav active={d.slug} />
      <article className="doc">
        <PageHead ch="10" kicker={`Docs · ${d.slug}`} title={d.title} sub={d.blurb} />
        <div className="doc-body">{d.body}</div>
      </article>
    </div>
  );
}
