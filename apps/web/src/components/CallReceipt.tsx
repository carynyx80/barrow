"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError, callLong, callMarket, isOffline, type Call, type CallCopy } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtPct, fmtPrice, fmtTime, short, toMs } from "@/lib/format";
import { usdg } from "@/lib/account";
import { useMarkets } from "@/lib/data";
import { Spec, SpecSheet } from "./hw";
import { TradeCard } from "./TradeCard";
import { Custodial, Empty, NotAdvice, Offline, PageHead, Section, Skel } from "./ui";

export function CallReceipt({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["call", id],
    queryFn: () => api<{ call: Call; copies: CallCopy[] }>(`/v1/calls/${encodeURIComponent(id)}`),
    refetchInterval: 15_000,
    retry: (n, e) => !(e instanceof ApiError && (e.status === 404 || e.status === 400)) && n < 1,
  });
  const mk = useMarkets();
  const call = q.data?.call;
  const copies = q.data?.copies ?? [];
  const head = (meta?: React.ReactNode) => <PageHead kicker="Call receipt" title={<>Receipt <span className="rx-id mono">{short(id, 8, 6)}</span></>} sub="Printed from Squawk's ledger. Never edited, never back-filled." right={<NotAdvice />} meta={meta} />;

  if (q.isLoading) return <div className="wrap">{head()}<Skel w="100%" h={160} /></div>;

  if (q.isError) {
    if (isOffline(q.error)) {
      return <div className="wrap">{head()}<Offline what="API offline">Receipts come from Squawk&apos;s ledger through the API, which is unreachable right now. <button className="linkbtn" onClick={() => void q.refetch()}>Retry</button></Offline></div>;
    }
    return (
      <div className="wrap">
        {head()}
        <div className="cols cols-6-6 rx-none">
          <div className="receipt" role="group" aria-label="Receipt">
            <p className="receipt-h">Squawk · call receipt</p>
            <p className="receipt-big">No record</p>
            <dl className="receipt-dl">
              <div><dt>Call id</dt><dd className="mono">{short(id, 10, 6)}</dd></div>
              <div><dt>Lookup</dt><dd>no call with this id</dd></div>
              <div><dt>Back-filled</dt><dd>never</dd></div>
            </dl>
            <p className="receipt-f">Receipts print from the ledger only.</p>
          </div>
          <div className="rx-side">
            <p className="empty-t">Call not found.</p>
            <p className="body-s">No call with this id exists on Squawk&apos;s books. Receipts are never invented or back-filled.</p>
            <Link className="btn btn-sm" href="/gangs">Go to the Gangs</Link>
          </div>
        </div>
      </div>
    );
  }
  if (!call) return <div className="wrap">{head()}<Empty title="Call not found." code="No record">The API returned no call for this id.</Empty></div>;

  const long = callLong(call);
  const mkt = callMarket(call);
  const idx = mk.data?.markets.find((m) => m.id === mkt)?.index ?? call.indexNow ?? null;
  const move = call.indexAtPost && idx ? ((Number(idx) - Number(call.indexAtPost)) / Number(call.indexAtPost)) * 100 : null;
  const open = toMs(call.windowEnds) > Date.now() && call.status !== "closed";
  return (
    <div className="wrap">
      {head()}
      <div className="cols cols-8-4">
        <div>
          <Section n="1" id="rx-h" title={<><span className={long ? "t-ok" : "t-bad"}>{long ? "▲ Long" : "▼ Short"}</span> <Link href={`/trade/${mkt}`}>{mkt}</Link>{call.leverage ? <span className="t-muted"> {call.leverage}×</span> : null}</>} aside={<Custodial />}>
            <SpecSheet>
              <Spec k="Caller" v={call.caller?.handle ? `@${call.caller.handle}` : call.caller?.address ? <a className="xlink" href={explorerAddr(call.caller.address)} target="_blank" rel="noopener noreferrer">{short(call.caller.address)}</a> : "—"} />
              <Spec k="Posted" v={Number.isFinite(toMs(call.postedAt)) ? new Date(toMs(call.postedAt)).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—"} />
              <Spec k="Copy window" v={open ? `open until ${fmtTime(call.windowEnds)}` : `ended ${fmtTime(call.windowEnds)}`} tone={open ? "pink" : undefined} />
              {call.sizeBucket && <Spec k="Size" v={call.sizeBucket} />}
              {call.callerFill && <Spec k="Caller fill" v={fmtPrice(call.callerFill, { max: 4 })} />}
              {call.indexAtPost && <Spec k="Index at post" v={fmtPrice(call.indexAtPost, { max: 4 })} />}
              {idx && <Spec k="Index now" v={fmtPrice(idx, { max: 4 })} />}
              {move !== null && <Spec k="Move since call" v={fmtPct(move)} tone={move >= 0 ? "ok" : "bad"} />}
              <Spec k="Copies / fades" v={`${call.copies ?? 0} / ${call.fades ?? 0}`} />
              {call.callerExitedEarly && <Spec k="Caller" v="exited early · payouts forfeited" tone="bad" />}
            </SpecSheet>
          </Section>
          <Section n="2" id="cp-h" title="Copies & fades" aside={<span className="mono">{copies.length} on the ledger</span>}>
            <div className="tbl-wrap" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Copies and fades of this call</caption>
                <thead><tr><th scope="col">Who</th><th scope="col">Action</th><th scope="col" className="r">Size</th><th scope="col" className="r">Fill</th><th scope="col" className="r">When</th></tr></thead>
                <tbody>
                  {copies.length === 0 ? <tr><td colSpan={5} className="tnone">Nobody has copied or faded this call{open ? " yet" : ""}.</td></tr>
                    : copies.map((c, i) => (
                      <tr key={i}>
                        <td className="mono">{c.handle ? `@${c.handle}` : short(c.owner)}</td>
                        <td className={`mono ${c.kind === "copy" ? "t-ok" : "t-bad"}`}>{c.kind}</td>
                        <td className="r mono">${usdg(c.sizeUsd)}</td>
                        <td className="r mono">{fmtPrice(c.fill, { max: 4 })}</td>
                        <td className="r mono t-muted">{fmtAgo(c.createdAt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Section>
        </div>
        <div>
          {open && <div className="rx-live"><TradeCard call={call} /></div>}
          <Section n="3" id="how-rx-h" title="How this is built">
            <p className="body-s">Calls, copies and fills are recorded on Squawk&apos;s ledger the moment they happen, priced at the Chainlink index. The window can&apos;t be extended and a call can&apos;t be edited. Nothing here is self-reported.</p>
          </Section>
        </div>
      </div>
    </div>
  );
}
