"use client";
import { useEffect, useState } from "react";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** "On this page": built from the article's own headings, numbered as sub-channels, with the current one lit. */
export function DocToc({ ch, next }: { ch: string; next?: { slug: string; title: string; n: string } }) {
  const [items, setItems] = useState<{ id: string; text: string }[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  useEffect(() => {
    const hs = Array.from(document.querySelectorAll<HTMLHeadingElement>(".doc-body h2"));
    hs.forEach((h) => { if (!h.id) h.id = slug(h.textContent ?? ""); });
    setItems(hs.map((h) => ({ id: h.id, text: h.textContent ?? "" })));
    if (!hs.length) return;
    const io = new IntersectionObserver((es) => {
      const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) setCur(vis[0].target.id);
    }, { rootMargin: "-90px 0px -60% 0px" });
    hs.forEach((h) => io.observe(h));
    return () => io.disconnect();
  }, []);
  return (
    <aside className="doc-toc">
      {items.length > 0 && (
        <nav aria-label="On this page">
          <p className="lbl">On this page</p>
          <ol>
            {items.map((it, i) => (
              <li key={it.id}>
                <a href={`#${it.id}`} className={cur === it.id ? "on" : ""}><span className="mono">{ch}.{i + 1}</span>{it.text}</a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {next && (
        <a className="doc-next" href={`/docs/${next.slug}`}>
          <span className="lbl">Next · {next.n}</span>
          <b>{next.title}</b>
          <span className="mono" aria-hidden="true">→</span>
        </a>
      )}
    </aside>
  );
}
