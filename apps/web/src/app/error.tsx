"use client";
import { useEffect } from "react";

const STALE = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module/i;

/** Page-level fallback. After a new release an open tab can ask for files that no longer exist: reload once to pick up the new ones. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (!STALE.test(`${error.name} ${error.message}`)) return;
    try {
      const t = Number(sessionStorage.getItem("sq_heal") ?? 0);
      if (Date.now() - t < 30_000) return;
      sessionStorage.setItem("sq_heal", String(Date.now()));
    } catch { /* storage blocked */ }
    window.location.reload();
  }, [error]);
  return (
    <main className="wrap" style={{ padding: "72px 0", maxWidth: 560 }}>
      <h1 style={{ fontFamily: "var(--serif)", fontSize: 40, marginBottom: 12 }}>This page did not load</h1>
      <p style={{ color: "var(--ink-2)", marginBottom: 24 }}>Barrow may have just been updated. Reloading usually fixes it. Your balance and positions are not affected.</p>
      <div style={{ display: "flex", gap: 12 }}>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
        <button className="btn" onClick={() => reset()}>Try again</button>
      </div>
    </main>
  );
}
