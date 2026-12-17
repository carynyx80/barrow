"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { marketById, params } from "@squawk/config";
import { callLong, callMarket, type Call } from "@/lib/api";
import { audio } from "@/lib/audio";
import { fmtPct, fmtPrice, short, toMs } from "@/lib/format";
import { usePrefs } from "@/lib/prefs";
import { useMarkets } from "@/lib/data";
import { useSignedIn } from "@/lib/auth";
import { usdg, useAccountData } from "@/lib/account";
import { orderError, usePlaceOrder } from "@/lib/orders";
import { CountdownBar } from "./Countdown";
import { Lbl, Spec, SpecSheet } from "./hw";
import { SignInKey } from "./SignInKey";

const bucket = (c: Call) => {
  if (c.sizeBucket) return c.sizeBucket;
  const n = Number(c.sizeUsd);
  if (!Number.isFinite(n)) return null;
  return n < 100 ? "<$100" : n < 1000 ? "$100–1k" : n < 10000 ? "$1k–10k" : ">$10k";
};
const secs = (t: number | string) => toMs(t) / 1000;

/** The confirm sheet: size, leverage, the risk line, then the order. */
function CopySheet({ call, kind, onClose, index }: { call: Call; kind: "copy" | "fade"; onClose(): void; index: string | null }) {
  const id = useId();
  const mkt = callMarket(call);
  const cfg = marketById(mkt);
  const cap = params.leverage[cfg?.kind ?? "CRYPTO"].base;
  const callerSide = callLong(call) ? "long" : "short";
  const side = kind === "copy" ? callerSide : callerSide === "long" ? "short" : "long";
  const [margin, setMargin] = useState("25");
  const [lev, setLev] = useState(Math.min(cap, Math.max(1, call.leverage ?? 2)));
  const acct = useAccountData();
  const { signedIn, me } = useSignedIn();
  const order = usePlaceOrder();
  const notional = Number(margin) * lev;
  const min = params.minCopyUsd.value;
  const own = !!me && !!call.caller?.address && me.address.toLowerCase() === call.caller.address.toLowerCase();
  const lacking = acct.data ? Number(margin) > Number(acct.data.balance) : false;
  const ok = signedIn && !own && Number(margin) > 0 && notional >= min && !lacking && !order.isPending;
  return (
    <div className="cue-sheet" role="dialog" aria-label={`${kind} this call`}>
      <div className="cue-sheet-h"><span className={`mono ${kind === "copy" ? "t-ok" : "t-bad"}`}>{kind.toUpperCase()} · {side.toUpperCase()} {mkt}</span><button className="tkey" onClick={onClose} aria-label="Close">×</button></div>
      <p>You fill at the index now{index ? <> (~{fmtPrice(index, { max: 4 })})</> : null}, not the caller&apos;s price.</p>
      <div className="cs-row">
        <label htmlFor={`${id}-m`}><Lbl>Margin</Lbl></label>
        <span className="cs-in"><span aria-hidden="true">$</span><input id={`${id}-m`} className="mono" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" /></span>
        <span className="mono t-muted">{acct.data ? `free ${usdg(acct.data.balance)}` : ""}</span>
      </div>
      <div className="cs-row">
        <label htmlFor={`${id}-l`}><Lbl>Leverage</Lbl></label>
        <input id={`${id}-l`} type="range" min={1} max={cap} step={1} value={lev} onChange={(e) => setLev(Number(e.target.value))} aria-valuetext={`${lev} times`} />
        <span className="mono">{lev}×</span>
      </div>
      <SpecSheet>
        <Spec k="Size (notional)" v={Number.isFinite(notional) ? `$${usdg(notional)}` : "—"} tone={notional > 0 && notional < min ? "warn" : undefined} />
        <Spec k={`${kind === "copy" ? "Copy" : "Fade"} fee`} v={`${params.copyFeeBps.value} bps + open fee`} />
      </SpecSheet>
      <p className="t-warn cs-risk">Copying carries the same risk as trading.</p>
      {own ? <p className="note warn">This is your own call. You can&apos;t copy or fade it.</p>
        : notional > 0 && notional < min ? <p className="note warn">Minimum size is ${min} notional.</p> : null}
      {!signedIn ? <SignInKey block label={`Sign in to ${kind}`} /> : (
        <button className={`key key-block ${kind === "copy" ? "key-copy" : "key-fade"}`} disabled={!ok}
          onClick={() => order.mutate({ marketId: mkt, side, marginUsd: margin, leverage: lev, callId: call.id, kind }, { onSuccess: onClose })}>
          {order.isPending ? "Sending…" : lacking ? "Not enough balance" : `Confirm ${kind}`}
        </button>
      )}
      {order.error && <p className="note bad" role="alert">{orderError(order.error)}</p>}
    </div>
  );
}

// A cue card for one real call from the API.
export function TradeCard({ call }: { call: Call }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [sheet, setSheet] = useState<null | "copy" | "fade">(null);
  const { callSounds } = usePrefs();
  const mk = useMarkets();
  useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []);
  const ends = secs(call.windowEnds);
  const open = ends > now && call.status !== "closed";
  const long = callLong(call);
  const mkt = callMarket(call);
  const index = mk.data?.markets.find((m) => m.id === mkt)?.index ?? call.indexNow ?? null;
  const fill = call.callerFill ?? call.indexAtPost ?? null;
  const delta = fill && index ? ((Number(index) - Number(fill)) / Number(fill)) * 100 : null;
  const handle = call.caller?.handle ? `@${call.caller.handle}` : short(call.caller?.address);
  const total = Math.max(1, ends - secs(call.postedAt)) || params.copyWindowSec.value;
  return (
    <motion.article className={`cue ${long ? "cue-l" : "cue-s"} ${open ? "" : "closed"}`}
      initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}>
      <header className="cue-h">
        <span className="cue-code mono">CUE · {call.leverage && call.leverage > 1 ? "PERP" : "SPOT"}</span>
        <span className="cue-who mono">{handle}</span>
        {call.callerExitedEarly && <span className="eqtag eqtag-bad">CALLER EXITED EARLY</span>}
      </header>
      <div className="cue-title">
        <span className={`cue-side ${long ? "t-ok" : "t-bad"}`}>{long ? "LONG" : "SHORT"}</span>
        <Link href={`/trade/${mkt}`} className="cue-mkt">{mkt}</Link>
        {call.leverage ? <span className="cue-lev mono">{call.leverage}×</span> : null}
      </div>
      <CountdownBar endsAt={ends} total={total} watch={open && callSounds} />
      {fill && (
        <p className="cue-gap mono" aria-live="off">
          Caller filled at <b>{fmtPrice(fill, { max: 4 })}</b> · you&apos;d fill at ~<b>{index ? fmtPrice(index, { max: 4 }) : "—"}</b>
          {delta !== null && <span className={delta === 0 ? "" : (delta > 0) === long ? "t-ok" : "t-bad"}> ({fmtPct(delta, Math.abs(delta) < 0.1 ? 3 : 2)})</span>}
        </p>
      )}
      <SpecSheet className="cue-specs">
        {bucket(call) && <Spec k="Size" v={bucket(call)} />}
        <Spec k="Copies / fades" v={`${call.copies ?? 0} / ${call.fades ?? 0}`} />
      </SpecSheet>
      {!sheet && (
        <div className="cue-keys">
          <button className="key key-copy" disabled={!open} onClick={() => { audio.play("copy"); setSheet("copy"); }}>COPY</button>
          <button className="key key-fade" disabled={!open} onClick={() => { audio.play("fade"); setSheet("fade"); }}>FADE</button>
        </div>
      )}
      {sheet && open && <CopySheet call={call} kind={sheet} index={index} onClose={() => setSheet(null)} />}
      <footer className="cue-f mono"><span>NOT ADVICE</span><Link href={`/calls/${encodeURIComponent(call.id)}`}>Receipt →</Link></footer>
    </motion.article>
  );
}

// Empty-state cue card: a designed standby with the real window length and no invented numbers.
export function GhostCard({ text, title = "Nothing on the wire" }: { text?: string; title?: string }) {
  return (
    <div className="cue cue-ghost" role="status" aria-label="No open calls. Listening for new calls.">
      <span className="cue-scan" aria-hidden="true" />
      <header className="cue-h"><span className="cue-code mono">CUE · STANDING BY</span><span className="cue-listen mono" aria-hidden="true"><i />LISTENING</span></header>
      <div className="cue-title"><span className="cue-ghost-t">{title}</span></div>
      <CountdownBar idle total={params.copyWindowSec.value} />
      <p className="cue-note">{text ?? "When a member trades and posts it, the call cuts in here with three minutes on the clock."}</p>
      <div className="cue-keys" aria-hidden="true"><span className="gkey">COPY</span><span className="gkey">FADE</span></div>
      <p className="cue-scan-t mono" aria-hidden="true">Listening for calls</p>
    </div>
  );
}
