import Link from "next/link";
import { docs } from "@/lib/docs";
export function DocNav({ active }: { active?: string }) {
  return (
    <nav className="doc-nav" aria-label="Docs">
      {docs.map((d) => <Link key={d.slug} href={`/docs/${d.slug}`} className={active === d.slug ? "on" : ""} aria-current={active === d.slug ? "page" : undefined}>{d.slug}</Link>)}
    </nav>
  );
}
