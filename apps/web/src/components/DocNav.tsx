import Link from "next/link";
import { docs } from "@/lib/docs";
export function DocNav({ active }: { active?: string }) {
  return (
    <nav className="doc-nav" aria-label="Docs">
      {docs.map((d, i) => (
        <Link key={d.slug} href={`/docs/${d.slug}`} className={active === d.slug ? "on" : ""} aria-current={active === d.slug ? "page" : undefined}>
          <span className="mono">{String(i + 1).padStart(2, "0")}</span>{d.slug}
        </Link>
      ))}
    </nav>
  );
}
