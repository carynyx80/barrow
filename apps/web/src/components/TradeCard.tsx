"use client";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { marketById, params } from "@squawk/config";
import { callLong, callMarket, type Call } from "@/lib/api";
import { audio } from "@/lib/audio";
import { fmtPct, fmtPrice, fmtTime, short, toMs } from "@/lib/format";
import { usePrefs } from "@/lib/prefs";
import { useMarkets } from "@/lib/data";
import { useSignedIn } from "@/lib/auth";
import { usdg, useAccountData } from "@/lib/account";
import { orderError, usePlaceOrder } from "@/lib/orders";
import { CountdownBar } from "./Countdown";
import { SignInKey } from "./SignInKey";

const bucket = (c: Call) => {
  if (c.sizeBucket) return c.sizeBucket;
  const n = Number(c.sizeUsd);
  if (!Number.isFinite(n)) return null;
  return n < 100 ? "<$100" : n < 1000 ? "$100 to $1k" : n < 10000 ? "$1k to $10k" : ">$10k";
};
const secs = (t: number | string) => toMs(t) / 1000;
const dash = (id: string) => id.replace("-", "/");

/** The confirm form inside the slip: margin, leverage, the risk line, then the order. */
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
    <div className="cue-sheet" role="group" aria-label={`${kind} this call`}>
      <div className="cue-sheet-h">
        <b>{kind === "copy" ? "Copy" : "Fade"}: you go {side} {dash(mkt)}</b>
        <button className="iconbtn" onClick={onClose} aria-label="Close">×</button>
      </div>
      <p className="cue-sheet-p">You fill at the index now{index ? <> (about {fmtPrice(index, { max: 4 })})</> : null}, not at the caller&apos;s price.</p>
      <div className="cs-row">
        <label htmlFor={`${id}-m`}>Margin</label>
        <span className="cs-in"><span aria-hidden="true">$</span><input id={`${id}-m`} className="mono" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" /></span>
        <span className="mono cs-aux">{acct.data ? `free ${usdg(acct.data.balance)}` : ""}</span>
      </div>
      <div className="cs-row">
        <label htmlFor={`${id}-l`}>Leverage</label>
        <input id={`${id}-l`} type="range" min={1} max={cap} step={1} value={lev} onChange={(e) => setLev(Number(e.target.value))} aria-valuetext={`${lev} times`} />
        <span className="mono cs-aux">{lev}×</span>
      </div>
      <dl className="cs-facts">
        <div><dt>Size</dt><dd className="mono">{Number.isFinite(notional) ? `$${usdg(notional)}` : "Hidden"}</dd></div>
        <div><dt>{kind === "copy" ? "Copy" : "Fade"} fee</dt><dd className="mono">{params.copyFeeBps.value} bps + open fee</dd></div>
      </dl>
      <p className="cs-risk">Copying carries the same risk as trading.</p>
      {own ? <p className="note warn">This is your own call. You can&apos;t copy or fade it.</p>
        : notional > 0 && notional < min ? <p className="note warn">Minimum size is ${min} notional.</p> : null}
      {!signedIn ? <SignInKey block label={`Sign in to ${kind}`} /> : (
        <button className={`btn btn-block btn-onbrand key-${kind}`} disabled={!ok}
          onClick={() => order.mutate({ marketId: mkt, side, marginUsd: margin, leverage: lev, callId: call.id, kind }, { onSuccess: onClose })}>
          {order.isPending ? "Sending…" : lacking ? "Not enough balance" : `Confirm ${kind}`}
        </button>
      )}
      {order.error && <p className="note bad" role="alert">{orderError(order.error)}</p>}
    </div>
  );
}

/** One real call from the ledger, printed as a purple slip while its window is open. */
export function TradeCard({ call, lead = false }: { call: Call; lead?: boolean }) {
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
  const size = bucket(call);
  return (
    <article className={`cue slip ${lead ? "slip-lead" : ""} ${open ? "" : "slip-closed closed"}`} aria-label={`${long ? "Long" : "Short"} ${mkt} call by ${handle}`}>
      <header className="slip-h">
        <span className="slip-k">Call · {call.leverage && call.leverage > 1 ? "Perp" : "Spot"}</span>
        <span className="slip-who">{handle}</span>
        <span className="slip-at mono">{fmtTime(call.postedAt)} UTC</span>
      </header>
      <h3 className="slip-t">
        <span className="slip-side"><span aria-hidden="true">{long ? "▲" : "▼"}</span> {long ? "Long" : "Short"}</span>{" "}
        <Link href={`/trade/${mkt}`} className="slip-mkt">{dash(mkt)}</Link>
        {call.leverage ? <span className="slip-lev"> {call.leverage}×</span> : null}
      </h3>
      {call.callerExitedEarly && <p className="slip-flag">Caller exited early</p>}
      <CountdownBar endsAt={ends} total={total} watch={open && callSounds} />
      {fill && (
        <p className="cue-gap slip-gap">
          Caller filled at <b className="mono">{fmtPrice(fill, { max: 4 })}</b>; you&apos;d fill at about <b className="mono">{index ? fmtPrice(index, { max: 4 }) : "…"}</b>
          {delta !== null && <span className="mono"> ({fmtPct(delta, Math.abs(delta) < 0.1 ? 3 : 2)})</span>}
        </p>
      )}
      <dl className="slip-facts">
        {size && <div><dt>Size</dt><dd className="mono">{size}</dd></div>}
        <div><dt>Copies</dt><dd className="mono">{call.copies ?? 0}</dd></div>
        <div><dt>Fades</dt><dd className="mono">{call.fades ?? 0}</dd></div>
      </dl>
      {!sheet && (
        <div className="slip-keys">
          <button className="btn btn-onbrand key-copy" disabled={!open} onClick={() => { audio.play("copy"); setSheet("copy"); }}>Copy</button>
          <button className="btn btn-onbrand-ghost key-fade" disabled={!open} onClick={() => { audio.play("fade"); setSheet("fade"); }}>Fade</button>
        </div>
      )}
      {sheet && open && <CopySheet call={call} kind={sheet} index={index} onClose={() => setSheet(null)} />}
      <footer className="slip-f"><span>Not advice</span><Link href={`/calls/${encodeURIComponent(call.id)}`}>Receipt<span className="sr-only"> for this call</span> →</Link></footer>
    </article>
  );
}

/** No open call: say so, with the real window length and nothing invented. */
export function GhostCard({ text, title = "Waiting for the next call", lead = false }: { text?: string; title?: string; lead?: boolean }) {
  return (
    <div className={`cue cue-ghost slip slip-empty ${lead ? "slip-lead" : ""}`} role="status">
      <header className="slip-h"><span className="slip-k">Calls</span><span className="slip-who">listening</span></header>
      <p className="slip-t">{title}</p>
      <CountdownBar idle total={params.copyWindowSec.value} />
      <p className="slip-gap">{text ?? "When a member trades and posts it, the call lands here with three minutes on the clock."}</p>
      <div className="slip-keys"><Link className="btn btn-onbrand" href="/trade/BTC-USD">Open a ticket</Link><Link className="btn btn-onbrand-ghost" href="/gangs">Find a Gang</Link></div>
    </div>
  );
}
