import Link from "next/link";

export default function NotFound() {
  return (
    <section className="wrap nf" aria-labelledby="nf-h">
      <p className="kicker">Error 404</p>
      <h1 id="nf-h" className="nf-t">This page isn&apos;t in the paper.</h1>
      <p className="lead-dek">The page you asked for doesn&apos;t exist, or it moved. Nothing has been printed here.</p>
      <p className="btnrow"><Link className="btn btn-primary" href="/">Back to the floor</Link><Link className="btn" href="/docs">Read the docs</Link></p>
    </section>
  );
}
