"use client";
import Link from "next/link";
import { useState } from "react";
import type { Position } from "@/lib/api";
import { signedUsdg, usdg, usePositions } from "@/lib/account";
import { useMarkets } from "@/lib/data";
import { useAddMargin, useClosePosition, orderError } from "@/lib/orders";
import { fmtAgo, fmtPrice } from "@/lib/format";
import { SignInKey } from "./SignInKey";
import { Skel } from "./ui";

const kindTag = (p: Position) => (p.spot ? "spot" : p.kind === "own" ? "own" : p.kind);

function Row({ p, index }: { p: Position; index: string | null }) {
  const close = useClosePosition();
  const margin = useAddMargin();
  const [open, setOpen] = useState<null | "close" | "margin">(null);
  const [amt, setAmt] = useState("");
  const pnl = p.pnl === null ? null : Number(p.pnl);
  const err = close.error ? orderError(close.error) : margin.error ? orderError(margin.error) : null;
  const label = `${p.side.toUpperCase()} ${p.marketId}`;
  return (
    <>
      <tr className={`pos-r ${p.side === "long" ? "pos-l" : "pos-s"}`}>
        <td data-label="Market"><Link href={p.spot ? "/spot" : `/trade/${p.marketId}`} className="pos-m"><b>{p.marketId}</b></Link><span className="pos-k">{kindTag(p)}</span></td>
        <td data-label="Side"><span className={`mono ${p.side === "long" ? "t-ok" : "t-bad"}`}>{p.spot ? "Hold" : p.side === "long" ? "▲ Long" : "▼ Short"}</span>{!p.spot && <span className="mono t-muted"> {p.leverage}×</span>}</td>
        <td data-label="Notional" className="r mono">{usdg(p.notional)}</td>
        <td data-label="Entry" className="r mono">{fmtPrice(p.entry, { max: 4 })}</td>
        <td data-label="Index" className="r mono">{index ? fmtPrice(index, { max: 4 }) : "—"}</td>
        <td data-label="Liq." className="r mono t-muted">{p.liqPrice ? fmtPrice(p.liqPrice, { max: 4 }) : "none"}</td>
        <td data-label="Margin" className="r mono">{usdg(p.margin)}</td>
        <td data-label="PnL" className={`r mono pos-pnl ${pnl === null ? "" : pnl >= 0 ? "t-ok" : "t-bad"}`}>{signedUsdg(p.pnl)}</td>
        <td className="r pos-act">
          <button className="btn btn-sm" aria-expanded={open === "close"} onClick={() => setOpen(open === "close" ? null : "close")}>Close<span className="sr-only"> {label}</span></button>
          {!p.spot && <button className="btn btn-sm" aria-expanded={open === "margin"} onClick={() => setOpen(open === "margin" ? null : "margin")}>+ Margin<span className="sr-only"> for {label}</span></button>}
        </td>
      </tr>
      {open && (
        <tr className="pos-x"><td colSpan={9}>
          {open === "close" ? (
            <div className="pos-xin" role="group" aria-label={`Close ${label}`}>
              <span className="lbl">Close how much</span>
              {[0.25, 0.5, 1].map((f) => (
                <button key={f} className={`btn btn-sm ${f === 1 ? "btn-primary" : ""}`} disabled={close.isPending}
                  onClick={() => close.mutate({ id: p.id, fraction: f, label }, { onSuccess: () => setOpen(null) })}>{f === 1 ? "All" : `${f * 100}%`}</button>
              ))}
              <span className="mono t-muted pos-hint">Fills at the index-pegged exit price. Closes within 60 s of opening keep losses, not gains.</span>
            </div>
          ) : (
            <form className="pos-xin" onSubmit={(e) => { e.preventDefault(); if (amt) margin.mutate({ id: p.id, amount: amt }, { onSuccess: () => { setOpen(null); setAmt(""); } }); }}>
              <label className="lbl" htmlFor={`am-${p.id}`}>Add margin</label>
              <input id={`am-${p.id}`} className="input mono pos-in" inputMode="decimal" placeholder="USDG" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
              <button className="btn btn-primary btn-sm" disabled={!amt || margin.isPending}>{margin.isPending ? "Adding" : "Add"}</button>
              <span className="mono t-muted pos-hint">Moves USDG from your free balance. Pushes liquidation further away.</span>
            </form>
          )}
          {err && <p className="note bad" role="alert">{err}</p>}
        </td></tr>
      )}
    </>
  );
}

export function OpenPositions({ marketId, spot }: { marketId?: string; spot?: boolean }) {
  const q = usePositions("open");
  const mk = useMarkets();
  const rows = (q.data?.positions ?? []).filter((p) => (!marketId || p.marketId === marketId) && (spot === undefined || !!p.spot === spot));
  const idx = (id: string) => mk.data?.markets.find((m) => m.id === id)?.index ?? null;
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl pos-t stack">
        <caption className="sr-only">Open positions</caption>
        <thead><tr><th scope="col">Market</th><th scope="col">Side</th><th scope="col" className="r">Notional</th><th scope="col" className="r">Entry</th><th scope="col" className="r">Index</th><th scope="col" className="r">Liq.</th><th scope="col" className="r">Margin</th><th scope="col" className="r">PnL</th><th scope="col" className="r"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {!q.signedIn ? <tr><td colSpan={9} className="tnone">Sign in to see your positions. <SignInKey inline /></td></tr>
            : q.isLoading ? <tr><td colSpan={9}><Skel w="100%" h={14} /></td></tr>
            : q.isError ? <tr><td colSpan={9} className="tnone">Positions come from the Barrow API, which is unreachable.</td></tr>
            : rows.length === 0 ? <tr><td colSpan={9} className="tnone">No open {marketId ? `${marketId} ` : ""}{spot ? "spot holdings" : "positions"}.</td></tr>
            : rows.map((p) => <Row key={p.id} p={p} index={idx(p.marketId)} />)}
        </tbody>
      </table>
    </div>
  );
}

export function ClosedPositions() {
  const q = usePositions("closed");
  const rows = q.data?.positions ?? [];
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl pos-t stack">
        <caption className="sr-only">Closed positions</caption>
        <thead><tr><th scope="col">Market</th><th scope="col">Side</th><th scope="col" className="r">Notional</th><th scope="col" className="r">Entry</th><th scope="col">Result</th><th scope="col" className="r">Realized</th><th scope="col" className="r">Closed</th></tr></thead>
        <tbody>
          {!q.signedIn ? <tr><td colSpan={7} className="tnone">Sign in to see your history.</td></tr>
            : q.isLoading ? <tr><td colSpan={7}><Skel w="100%" h={14} /></td></tr>
            : q.isError ? <tr><td colSpan={7} className="tnone">History comes from the Barrow API, which is unreachable.</td></tr>
            : rows.length === 0 ? <tr><td colSpan={7} className="tnone">No closed positions yet.</td></tr>
            : rows.map((p) => {
              const r = Number(p.realizedPnl);
              return (
                <tr key={p.id}>
                  <td data-label="Market"><b>{p.marketId}</b> <span className="pos-k">{kindTag(p)}</span></td>
                  <td data-label="Side" className={`mono ${p.side === "long" ? "t-ok" : "t-bad"}`}>{p.side === "long" ? "▲ Long" : "▼ Short"} <span className="t-muted">{p.leverage}×</span></td>
                  <td data-label="Notional" className="r mono">{usdg(p.notional)}</td>
                  <td data-label="Entry" className="r mono">{fmtPrice(p.entry, { max: 4 })}</td>
                  <td data-label="Result" className={`mono ${p.status === "liquidated" ? "t-bad" : "t-muted"}`}>{p.status}</td>
                  <td data-label="Realized" className={`r mono ${p.realizedPnl === null ? "" : r >= 0 ? "t-ok" : "t-bad"}`}>{signedUsdg(p.realizedPnl)}</td>
                  <td data-label="Closed" className="r mono t-muted">{fmtAgo(p.closedAt)}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}
