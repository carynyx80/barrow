"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { params } from "@squawk/config";
import type { Call } from "@/lib/api";
import { audio } from "@/lib/audio";
import { fmtPct, fmtPrice, short } from "@/lib/format";
import { usePrefs } from "@/lib/prefs";
import { CountdownBar } from "./Countdown";
import { Spec, SpecSheet } from "./hw";

const bucket = (usd?: string) => {
  const n = Number(usd);
  if (!Number.isFinite(n)) return null;
  return n < 100 ? "<$100" : n < 1000 ? "$100–1k" : n < 10000 ? "$1k–10k" : ">$10k";
};

// A cue card for one real call from the API. COPY / FADE stay locked until the contracts are deployed.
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
    <motion.article className={`cue ${long ? "cue-l" : "cue-s"} ${open ? "" : "closed"}`}
      initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}>
      <header className="cue-h">
        <span className="cue-code mono">CUE · {call.venue === "SPOT" ? "SPOT" : "PERP"}</span>
        <span className="cue-who mono">{handle}</span>
        {call.callerExitedEarly && <span className="eqtag eqtag-bad">CALLER EXITED EARLY</span>}
      </header>
      <div className="cue-title">
        <span className={`cue-side ${long ? "t-ok" : "t-bad"}`}>{call.side}</span>
        <Link href={`/trade/${call.market}`} className="cue-mkt">{call.market}</Link>
        {call.leverage ? <span className="cue-lev mono">{call.leverage}×</span> : null}
      </div>
      <CountdownBar endsAt={call.windowEnds} total={params.copyWindowSec.value} watch={open && callSounds} />
      <SpecSheet className="cue-specs">
        {bucket(call.sizeUsd) && <Spec k="Size" v={bucket(call.sizeUsd)} />}
        {call.callerFill && <Spec k="Caller fill" v={fmtPrice(call.callerFill)} />}
        {call.indexNow && <Spec k="Index now" v={fmtPrice(call.indexNow)} />}
        {delta !== null && <Spec k="Since call" v={fmtPct(delta)} tone={delta >= 0 ? "ok" : "bad"} />}
        <Spec k="Copies / fades" v={`${call.copies ?? 0} / ${call.fades ?? 0}`} />
      </SpecSheet>
      <div className="cue-keys">
        <button className="key key-copy" disabled={!open} onClick={() => { audio.play("copy"); setSheet("copy"); }}>COPY</button>
        <button className="key key-fade" disabled={!open} onClick={() => { audio.play("fade"); setSheet("fade"); }}>FADE</button>
      </div>
      {sheet && (
        <div className="cue-sheet" role="dialog" aria-label={`${sheet} this call`}>
          <p><b>{sheet === "copy" ? "Copy" : "Fade"} at the price now</b>, not the caller&apos;s price. Minimum ${params.minCopyUsd.value}.</p>
          <p className="t-warn">Copying carries the same risk as trading.</p>
          <div className="cue-keys">
            <button className="key key-label" disabled>{contractsDeployed ? "REVIEW IN WALLET" : "CONTRACTS NOT DEPLOYED"}</button>
            <button className="key key-ghost key-sm" onClick={() => setSheet(null)}>Close</button>
          </div>
        </div>
      )}
      <footer className="cue-f mono"><span>NOT ADVICE</span><Link href={`/calls/${encodeURIComponent(call.id)}`}>Receipt →</Link></footer>
    </motion.article>
  );
}

// Empty-state cue card: a designed standby with the real window length and no invented numbers.
export function GhostCard({ text, title = "Nothing on the wire" }: { text?: string; title?: string }) {
  return (
    <div className="cue cue-ghost" role="status" aria-label="No calls yet. Listening for calls on chain.">
      <span className="cue-scan" aria-hidden="true" />
      <header className="cue-h"><span className="cue-code mono">CUE · STANDING BY</span><span className="cue-listen mono" aria-hidden="true"><i />LISTENING</span></header>
      <div className="cue-title"><span className="cue-ghost-t">{title}</span></div>
      <CountdownBar idle total={params.copyWindowSec.value} />
      <p className="cue-note">{text ?? "When a member trades, the call cuts in here with three minutes on the clock."}</p>
      <div className="cue-keys" aria-hidden="true"><span className="gkey">COPY</span><span className="gkey">FADE</span></div>
      <p className="cue-scan-t mono" aria-hidden="true">Listening for calls on chain</p>
    </div>
  );
}
