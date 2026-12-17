import Link from "next/link";
import { Grille } from "@/components/Mark";

export default function NotFound() {
  return (
    <div className="empty" style={{ marginTop: 48, padding: "64px 24px" }}>
      <Grille className="empty-grille" cols={14} rows={4} gap={12} lit={[] } />
      <span className="onair big">DEAD AIR</span>
      <b style={{ fontSize: 22 }}>Nothing on this frequency.</b>
      <p>The page you asked for doesn&apos;t exist, or moved.</p>
      <Link className="btn btn-pink" href="/">Back to the floor</Link>
    </div>
  );
}
