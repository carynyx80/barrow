"use client";

/** Last-resort fallback when the root layout itself fails. Plain markup: the app's styles may not have loaded. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "72px 24px", maxWidth: 560, margin: "0 auto", color: "#14111f" }}>
        <h1 style={{ fontSize: 32, marginBottom: 12 }}>Barrow did not load</h1>
        <p style={{ color: "#555", marginBottom: 24 }}>Barrow may have just been updated. Reloading usually fixes it. Your balance and positions are not affected.</p>
        <button onClick={() => window.location.reload()} style={{ background: "#5b21b6", color: "#fff", border: 0, padding: "12px 20px", fontSize: 16, cursor: "pointer", marginRight: 12 }}>Reload</button>
        <button onClick={() => reset()} style={{ background: "#fff", border: "1px solid #14111f", padding: "11px 20px", fontSize: 16, cursor: "pointer" }}>Try again</button>
      </body>
    </html>
  );
}
