"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { params } from "@squawk/config";
import { api, ApiError, isOffline, type Call } from "@/lib/api";
import { explorerAddr, explorerTx } from "@/lib/runtime";
import { fmtPct, fmtPrice, fmtTime, short, toMs } from "@/lib/format";
import { Empty, NotAdvice, Offline, PageHead, Skel, StageNote, Unaudited } from "./ui";

type Receipt = Call & { txHash?: string; closedAt?: number | null; exitPrice?: string | null; copiedVolumeUsd?: string | null };

export function CallReceipt({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["call", id],
    queryFn: () => api<{ call: Receipt; contractsDeployed?: boolean } | Receipt>(`/v1/calls/${encodeURIComponent(id)}`),
    retry: (n, e) => !(e instanceof ApiError && (e.status === 404 || e.status === 400)) && n < 1,
  });
  const call: Receipt | undefined = q.data ? ("call" in q.data ? q.data.call : q.data) : undefined;

  const head = <PageHead kicker="Call receipt" title={<span className="mono" style={{ fontSize: "0.7em", wordBreak: "break-all" }}>{short(id, 10, 8)}</span>} right={<NotAdvice />} />;

  if (q.isLoading) return <>{head}<div className="panel-2"><Skel w="40%" h={22} /><div style={{ height: 12 }} /><Skel w="100%" h={90} r={14} /></div></>;

  if (q.isError) {
    if (isOffline(q.error)) {
      return <>{head}<Offline what="API offline">Receipts are read from on-chain events by the Squawk API, which is unreachable right now. <button className="mini" onClick={() => void q.refetch()}>Retry</button></Offline></>;
    }
    return (
      <>
        <StageNote stage={1} live={false}>Calls are on-chain events. The Squawk contracts are not deployed yet, so no call has ever been posted.</StageNote>
        {head}
        <Empty title="Call not found" action={<Link className="btn" href="/gangs">Go to the Gangs</Link>}>
          No call with this id exists. Until the contracts deploy, every call link resolves here: receipts are never invented or back-filled.
        </Empty>
      </>
    );
  }
  if (!call) return <>{head}<Empty title="Call not found">The API returned no call for this id.</Empty></>;

  const long = call.side === "LONG" || call.side === "BUY";
  const move = call.indexAtPost && call.indexNow ? ((Number(call.indexNow) - Number(call.indexAtPost)) / Number(call.indexAtPost)) * 100 : null;
  return (
    <>
      {head}
      <div className="g2">
        <section className="panel-2" aria-label="Call">
          <div className="panel-h"><h3><span className={`sidetag ${long ? "l" : "s"}`}>{call.side}</span> <Link href={`/trade/${call.market}`}>{call.market}</Link>{call.leverage ? <span className="mono muted"> {call.leverage}×</span> : null}</h3><Unaudited /></div>
          <ul className="kv-list">
            <li><span>Caller</span><em className="mono">{call.caller?.handle ? `@${call.caller.handle}` : call.caller?.address ? <a className="xlink" href={explorerAddr(call.caller.address)} target="_blank" rel="noopener noreferrer">{short(call.caller.address)}</a> : "—"}</em></li>
            <li><span>Venue</span><em>{call.venue === "SPOT" ? "Spot" : "Perp"}</em></li>
            <li><span>Posted</span><em className="mono">{Number.isFinite(toMs(call.postedAt)) ? new Date(toMs(call.postedAt)).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—"}</em></li>
            <li><span>Copy window</span><em className="mono">{params.copyWindowSec.value}s, ended {fmtTime(call.windowEnds)}</em></li>
            {call.callerFill && <li><span>Caller fill</span><em className="mono">{fmtPrice(call.callerFill)}</em></li>}
            {call.indexAtPost && <li><span>Index at post</span><em className="mono">{fmtPrice(call.indexAtPost)}</em></li>}
            {call.indexNow && <li><span>Index now</span><em className="mono">{fmtPrice(call.indexNow)}</em></li>}
            {move !== null && <li><span>Move since call</span><em className={`mono ${move >= 0 ? "up" : "dn"}`}>{fmtPct(move)}</em></li>}
            <li><span>Copies / fades</span><em className="mono">{call.copies ?? 0} / {call.fades ?? 0}</em></li>
            {call.callerExitedEarly && <li><span>Caller</span><em className="bad">exited early</em></li>}
          </ul>
          {call.txHash && <a className="btn" style={{ marginTop: 12 }} href={explorerTx(call.txHash)} target="_blank" rel="noopener noreferrer">View transaction</a>}
        </section>
        <section className="panel-2" aria-label="How this receipt is built">
          <div className="panel-h"><h3>How this is built</h3></div>
          <p className="muted-sm" style={{ marginTop: 0 }}>Every number on a receipt comes from chain events read by the indexer, priced at the oracle index. Nothing here is self-reported.</p>
        </section>
      </div>
    </>
  );
}
