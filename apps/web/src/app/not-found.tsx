import Link from "next/link";
import { Grille } from "@/components/Mark";

export default function NotFound() {
  return (
    <section className="dead" aria-labelledby="dead-h">
      <div className="dead-l">
        <span className="eqtag">404 · DEAD AIR</span>
        <h1 id="dead-h">Dead air</h1>
        <p>Nothing on this frequency. The page you asked for doesn&apos;t exist, or it moved.</p>
        <div><Link className="key key-pink" href="/">Back to channel 01</Link></div>
      </div>
      <div className="dead-r">
        <Grille className="dead-g" cols={40} rows={24} gap={12} r={1.4} />
        <span className="mono">NO CARRIER · KEYS 1–0 TUNE A CHANNEL</span>
      </div>
    </section>
  );
}
