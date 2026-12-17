"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { params } from "@squawk/config";
import { api, ApiError, isOffline, type Call } from "@/lib/api";
import { explorerAddr, explorerTx } from "@/lib/runtime";
import { fmtPct, fmtPrice, fmtTime, short, toMs } from "@/lib/format";
import { Spec, SpecSheet } from "./hw";
import { Empty, NotAdvice, Offline, PageHead, Section, Skel, StageNote, Unaudited } from "./ui";

type Receipt = Call & { txHash?: string; closedAt?: number | null; exitPrice?: string | null; copiedVolumeUsd?: string | null };

export function CallReceipt({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["call", id],
    queryFn: () => api<{ call: Receipt; contractsDeployed?: boolean } | Receipt>(`/v1/calls/${encodeURIComponent(id)}`),
    retry: (n, e) => !(e instanceof ApiError && (e.status === 404 || e.status === 400)) && n < 1,
  });
  const call: Receipt | undefined = q.data ? ("call" in q.data ? q.data.call : q.data) : undefined;
  const head = (meta?: React.ReactNode) => <PageHead ch="RX" kicker="Call receipt" title={<span className="rx-id mono">{short(id, 8, 6)}</span>} right={<NotAdvice />} meta={meta} />;

  if (q.isLoading) return <>{head()}<div className="pg-row" style={{ paddingTop: 20 }}><Skel w="40%" h={22} /><div style={{ height: 12 }} /><Skel w="100%" h={90} /></div></>;

  if (q.isError) {
    if (isOffline(q.error)) {
      return <>{head()}<div className="pg-row" style={{ paddingTop: 16 }}><Offline what="API offline">Receipts are read from on-chain events by the Squawk API, which is unreachable right now. <button className="linkbtn" onClick={() => void q.refetch()}>Retry</button></Offline></div></>;
    }
    return (
      <>
        {head(<StageNote stage={1} live={false}>Calls are on-chain events. The Squawk contracts are not deployed yet, so no call has ever been posted.</StageNote>)}
        <div className="rx-g">
          <div className="slip" role="group" aria-label="Receipt slip">
            <div className="slip-h mono"><span>SQUAWK · CALL RECEIPT</span><span>CHAIN 4663</span></div>
            <p className="slip-big">No record</p>
            <dl className="slip-dl mono">
              <div><dt>CALL ID</dt><dd>{short(id, 10, 6)}</dd></div>
              <div><dt>LOOKUP</dt><dd>no call with this id</dd></div>
              <div><dt>CONTRACTS</dt><dd>not deployed</dd></div>
              <div><dt>CALLS EVER POSTED</dt><dd>0</dd></div>
              <div><dt>BACK-FILLED</dt><dd>never</dd></div>
            </dl>
            <p className="slip-f mono">— receipts print from on-chain events only —</p>
          </div>
          <div className="rx-side">
            <span className="standby-code mono">NO RECORD</span>
            <b className="rx-t">Call not found</b>
            <p>No call with this id exists. Until the contracts deploy, every call link resolves here: receipts are never invented or back-filled.</p>
            <Link className="key key-ghost key-sm" href="/gangs">Go to the Gangs</Link>
          </div>
        </div>
      </>
    );
  }
  if (!call) return <>{head()}<div className="pg-row"><Empty title="Call not found" code="NO RECORD">The API returned no call for this id.</Empty></div></>;

  const long = call.side === "LONG" || call.side === "BUY";
  const move = call.indexAtPost && call.indexNow ? ((Number(call.indexNow) - Number(call.indexAtPost)) / Number(call.indexAtPost)) * 100 : null;
  return (
    <>
      {head()}
      <div className="pg-g g-84">
        <Section n="A" title={<><span className={long ? "t-ok" : "t-bad"}>{call.side}</span>&nbsp;<Link href={`/trade/${call.market}`}>{call.market}</Link>{call.leverage ? <span className="mono t-muted">&nbsp;{call.leverage}×</span> : null}</>} aside={<Unaudited />}>
          <SpecSheet>
            <Spec k="Caller" v={call.caller?.handle ? `@${call.caller.handle}` : call.caller?.address ? <a className="xlink" href={explorerAddr(call.caller.address)} target="_blank" rel="noopener noreferrer">{short(call.caller.address)}</a> : "—"} />
            <Spec k="Venue" v={call.venue === "SPOT" ? "Spot" : "Perp"} />
            <Spec k="Posted" v={Number.isFinite(toMs(call.postedAt)) ? new Date(toMs(call.postedAt)).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—"} />
            <Spec k="Copy window" v={`${params.copyWindowSec.value}s, ended ${fmtTime(call.windowEnds)}`} />
            {call.callerFill && <Spec k="Caller fill" v={fmtPrice(call.callerFill)} />}
            {call.indexAtPost && <Spec k="Index at post" v={fmtPrice(call.indexAtPost)} />}
            {call.indexNow && <Spec k="Index now" v={fmtPrice(call.indexNow)} />}
            {move !== null && <Spec k="Move since call" v={fmtPct(move)} tone={move >= 0 ? "ok" : "bad"} />}
            <Spec k="Copies / fades" v={`${call.copies ?? 0} / ${call.fades ?? 0}`} />
            {call.callerExitedEarly && <Spec k="Caller" v="exited early" tone="bad" />}
          </SpecSheet>
          {call.txHash && <a className="key key-ghost key-sm" style={{ marginTop: 14 }} href={explorerTx(call.txHash)} target="_blank" rel="noopener noreferrer">View transaction</a>}
        </Section>
        <Section n="B" title="How this is built">
          <p className="muted-sm" style={{ paddingTop: 14 }}>Every number on a receipt comes from chain events read by the indexer, priced at the oracle index. Nothing here is self-reported.</p>
        </Section>
      </div>
    </>
  );
}
