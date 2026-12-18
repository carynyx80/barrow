"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type LeaderRow } from "@/lib/api";
import { usdg } from "@/lib/account";
import { explorerAddr } from "@/lib/runtime";
import { short } from "@/lib/format";
import { Spec, SpecSheet } from "./hw";
import { NotAdvice, Offline, PageHead, Section, Skel } from "./ui";

const pct = (v: string | number | null | undefined, signed = false) => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const p = Math.abs(n) <= 1 && !signed ? n * 100 : n;
  return `${signed && p > 0 ? "+" : ""}${p.toFixed(1)}%`;
};

export function LeaderboardView() {
  const [win, setWin] = useState<"7d" | "30d">("7d");
  const q = useQuery({ queryKey: ["leaderboard", win], queryFn: () => api<{ rows: LeaderRow[]; formula: string }>(`/v1/leaderboard?window=${win}`), refetchInterval: 60_000, retry: 1 });
  const rows = q.data?.rows ?? [];
  const empty = !q.isLoading && !q.isError && rows.length === 0;
  const maxVol = Math.max(1, ...rows.map((r) => Number(r.copiedVolume) || 0));
  return (
    <div className="wrap">
      <PageHead ch="06" kicker={`Callers · ${win}`} title="Leaderboard" sub="Ranked only from fills and closes on Squawk's ledger, priced at the Chainlink index. No self-reported PnL, no screenshots. Flagged sybil activity is excluded."
        right={<NotAdvice />} />
      <div className="cols cols-8-4">
        <Section n="1" title="Standings" id="stand-h" aside={
          <div className="seg" role="group" aria-label="Window">{(["7d", "30d"] as const).map((w) => <button key={w} className={win === w ? "on" : ""} aria-pressed={win === w} onClick={() => setWin(w)}>{w}</button>)}</div>
        }>
          {q.isError ? <Offline what="API offline">The leaderboard is computed by the API from the ledger.</Offline> : (
            <div className="tbl-wrap" tabIndex={0}>
              <table className="tbl board">
                <caption className="sr-only">Caller standings, {win}</caption>
                <thead><tr><th scope="col">Rank</th><th scope="col">Caller</th><th scope="col" className="r">Calls</th><th scope="col">Copied volume</th><th scope="col" className="r">Copier median</th><th scope="col" className="r">Hit 1 h</th><th scope="col" className="r">Earned</th></tr></thead>
                <tbody>
                  {q.isLoading ? <tr><td colSpan={7}><Skel w="100%" h={14} /></td></tr> : empty ? (
                    <tr><td colSpan={7} className="tnone tnone-big"><span className="empty-t">No ranked callers in this window yet.</span> The leaderboard fills from real calls only. No row is ever back-filled.</td></tr>
                  ) : rows.map((r) => {
                    const med = r.copierMedianPnlPct === null ? null : Number(r.copierMedianPnlPct);
                    return (
                      <tr key={r.address} className={r.rank <= 3 ? "board-top" : ""}>
                        <td className="board-rk">{r.rank}</td>
                        <td><a className="addr" href={explorerAddr(r.address)} target="_blank" rel="noopener noreferrer">{r.handle ? `@${r.handle}` : short(r.address)}</a></td>
                        <td className="r mono">{r.calls}</td>
                        <td><span className="depth"><i style={{ width: `${Math.max(2, (Number(r.copiedVolume) / maxVol) * 100).toFixed(1)}%` }} /><span className="mono">${usdg(r.copiedVolume, 0)}</span></span></td>
                        <td className={`r mono ${med === null ? "t-muted" : med >= 0 ? "t-ok" : "t-bad"}`}>{pct(r.copierMedianPnlPct, true)}</td>
                        <td className="r mono">{pct(r.hitRate1h)}</td>
                        <td className="r mono">{usdg(r.earnings)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 0 && <p className="cap">Earnings are the caller&apos;s 45% share of copy fees, released after a 24 h escrow.</p>}
        </Section>
        <Section n="2" title="Method" id="method-h" aside={<span>served by the API</span>}>
          <SpecSheet>
            <Spec k="Source" v="ledger fills & closes" />
            <Spec k="Price" v="Chainlink index" />
            <Spec k="Volume" v={`copied, ${win}`} />
            <Spec k="Copier outcome" v="median PnL at close" />
            <Spec k="Hit rate" v="index moved the called way at +1 h" />
            <Spec k="Excluded" v="sybil-flagged copiers" />
          </SpecSheet>
          {q.data?.formula ? <blockquote className="pull">{q.data.formula}</blockquote> : <p className="body-s t-muted">{q.isLoading ? "Reading…" : "Formula text unavailable while the API is offline."}</p>}
          <p className="body-s">Full method: <Link className="xlink" href="/docs/leaderboard">how the leaderboard is computed</Link>.</p>
        </Section>
      </div>
    </div>
  );
}
