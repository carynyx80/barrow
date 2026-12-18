import Link from "next/link";
import { docs } from "@/lib/docs";
export function DocNav({ active }: { active?: string }) {
  return (
    <nav className="doc-nav" aria-label="Chapters">
      <p className="lbl">Chapters</p>
      <ol>
        {docs.map((d, i) => (
          <li key={d.slug}>
            <Link href={`/docs/${d.slug}`} className={active === d.slug ? "on" : ""} aria-current={active === d.slug ? "page" : undefined}>
              <span className="mono">{i + 1}</span>{d.title}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
