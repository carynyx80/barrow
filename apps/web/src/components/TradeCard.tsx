"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { params } from "@squawk/config";
import type { Call } from "@/lib/api";
import { audio } from "@/lib/audio";
import { fmtPct, fmtPrice, short } from "@/lib/format";
import { CountdownRing } from "./Countdown";
import { usePrefs } from "@/lib/prefs";

const bucket = (usd?: string) => {
  const n = Number(usd);
  if (!Number.isFinite(n)) return null;
  return n < 100 ? "<$100" : n < 1000 ? "$100–1k" : n < 10000 ? "$1k–10k" : ">$10k";
};

// Renders only real calls from the API. Copy/Fade stay disabled until the contracts are deployed.
export function TradeCard({ call, contractsDeployed = false }: { call: Call; contractsDeployed?: boolean }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [sheet, setSheet] = useState<null | "copy" | "fade">(null);
  const { callSounds } = usePrefs();
  useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []);
  const open = call.windowEnds > now;
  const long = call.side === "LONG" || call.side === "BUY";
  const delta = call.indexAtPost && call.indexNow ? ((Number(call.indexNow) - Number(call.indexAtPost)) / Number(call.indexAtPost)) * 100 : null;
  const handle = call.caller?.handle ? `@${call.caller.handle}` : short(call.caller?.address);
  return (
    <motion.article className={`tcard ${long ? "is-long" : "is-short"} ${open ? "" : "closed"}`}
      initial={{ opacity: 0, scale: 1.04, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}>
      <header className="tcard-h">
        <div className="tcard-who"><span className="avatar">{(call.caller?.handle ?? call.caller?.address ?? "?").slice(0, 2).toUpperCase()}</span><b>{handle}</b><span className="muted">{call.venue === "SPOT" ? "Spot" : "Perp"}</span></div>
        {call.callerExitedEarly && <span className="badge badge-bad">Caller exited early</span>}
      </header>
      <div className="tcard-body">
        <div>
          <div className="tcard-mkt"><span className={`sidetag ${long ? "l" : "s"}`}>{call.side}</span><Link href={`/trade/${call.market}`}>{call.market}</Link>{call.leverage ? <span className="mono muted">{call.leverage}×</span> : null}</div>
          <dl className="tcard-kv">
            {bucket(call.sizeUsd) && <div><dt>Size</dt><dd className="mono">{bucket(call.sizeUsd)}</dd></div>}
            {call.callerFill && <div><dt>Caller fill</dt><dd className="mono">{fmtPrice(call.callerFill)}</dd></div>}
            {call.indexNow && <div><dt>Index now</dt><dd className="mono">{fmtPrice(call.indexNow)}</dd></div>}
            {delta !== null && <div><dt>Since call</dt><dd className={`mono ${delta >= 0 ? "up" : "dn"}`}>{fmtPct(delta)}</dd></div>}
          </dl>
        </div>
        <CountdownRing endsAt={call.windowEnds} total={params.copyWindowSec.value} size={70} watch={open && callSounds} />
      </div>
      <div className="tcard-counts mono"><span>{call.copies ?? 0} copies</span><span>{call.fades ?? 0} fades</span></div>
      <div className="tcard-btns">
        <button className="btn-copy" disabled={!open} onClick={() => { audio.play("copy"); setSheet("copy"); }}>COPY</button>
        <button className="btn-fade" disabled={!open} onClick={() => { audio.play("fade"); setSheet("fade"); }}>FADE</button>
      </div>
      {sheet && (
        <div className="tsheet" role="dialog" aria-label={`${sheet} this call`}>
          <p><b>{sheet === "copy" ? "Copy" : "Fade"} at the price now</b>, not the caller&apos;s price. Minimum ${params.minCopyUsd.value}.</p>
          <p className="warnline">Copying carries the same risk as trading.</p>
          <button className="cta cta-sm" disabled>{contractsDeployed ? "Review in wallet" : "Contracts not deployed yet"}</button>
          <button className="mini" onClick={() => setSheet(null)}>Close</button>
        </div>
      )}
      <footer className="tcard-f"><span>Not advice</span><Link href={`/calls/${encodeURIComponent(call.id)}`}>Receipt</Link></footer>
    </motion.article>
  );
}

// Empty-state ghost: the card's frame with the real copy-window length, no numbers.
export function GhostCard({ text = "No calls yet. When a member trades, the call lands here with a 3:00 copy window." }: { text?: string }) {
  return (
    <div className="tcard ghost" aria-label="No calls yet">
      <div className="tcard-body">
        <div className="ghost-lines"><span /><span /><span /></div>
        <CountdownRing idle total={params.copyWindowSec.value} size={70} />
      </div>
      <p className="ghost-t">{text}</p>
      <div className="tcard-btns"><button className="btn-copy" disabled>COPY</button><button className="btn-fade" disabled>FADE</button></div>
    </div>
  );
}
