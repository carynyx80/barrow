"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, type Withdrawal } from "@/lib/api";
import { isCompany, usdg, useAdminOverview, useCompanyWallet } from "@/lib/account";
import { useSignedIn } from "@/lib/auth";
import { useUsdgTransfer } from "@/lib/usdg";
import { explorerAddr, explorerTx } from "@/lib/runtime";
import { fmtAgo, fmtInt, short } from "@/lib/format";
import { audio } from "@/lib/audio";
import { Lbl } from "./hw";
import { SignInKey } from "./SignInKey";
import { Offline, PageHead, Section, Skel } from "./ui";

type Q = Withdrawal & { owner?: string };

function PayRow({ w }: { w: Q }) {
  const qc = useQueryClient();
  const tx = useUsdgTransfer();
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState("");
  const [paidErr, setPaidErr] = useState<string | null>(null);
  const mark = useMutation({
    mutationFn: (txHash: string) => post(`/v1/admin/withdrawals/${encodeURIComponent(w.id)}/paid`, { txHash }),
    onSuccess: () => { audio.play("clack"); void qc.invalidateQueries({ queryKey: ["admin-wd"] }); void qc.invalidateQueries({ queryKey: ["admin-overview"] }); },
    onError: (e) => setPaidErr((e as Error).message),
  });
  const rej = useMutation({
    mutationFn: () => post(`/v1/admin/withdrawals/${encodeURIComponent(w.id)}/reject`, { reason: reason.trim() }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin-wd"] }); void qc.invalidateQueries({ queryKey: ["admin-overview"] }); },
  });
  const pay = async () => {
    setPaidErr(null);
    const h = await tx.send(w.to as `0x${string}`, w.amount, { waitReceipt: true });
    if (h) mark.mutate(h);
  };
  const phase = tx.phase === "switching" ? "Switching chain…" : tx.phase === "signing" ? "Confirm in wallet…" : tx.phase === "mining" ? "Waiting for receipt…" : mark.isPending ? "Recording…" : null;
  return (
    <li className="aq-row">
      <span className="aq-amt mono">{usdg(w.amount)}<small> USDG</small></span>
      <span className="aq-to">
        <Lbl>To</Lbl>
        <a className="xlink mono" href={explorerAddr(w.to)} target="_blank" rel="noopener noreferrer">{short(w.to, 8, 6)}</a>
        {w.owner && w.owner.toLowerCase() !== w.to.toLowerCase() && <span className="mono t-warn">owner {short(w.owner)}</span>}
      </span>
      <span className="mono t-muted aq-when">{fmtAgo(w.createdAt)}</span>
      <span className="aq-act">
        <button className="key key-pink key-sm" disabled={!!phase} onClick={() => void pay()}>{phase ?? "Pay"}</button>
        <button className="key key-ghost key-sm" aria-expanded={reject} onClick={() => setReject((r) => !r)}>Reject</button>
      </span>
      {tx.hash && <p className="aq-tx mono">tx <a className="xlink" href={explorerTx(tx.hash)} target="_blank" rel="noopener noreferrer">{short(tx.hash, 10, 6)}</a>{mark.isSuccess ? " · recorded paid" : ""}</p>}
      {(tx.error || paidErr) && (
        <div className="aq-err">
          <p className="note bad" role="alert">{tx.error ?? paidErr}</p>
          {tx.hash && paidErr && <button className="key key-ghost key-sm" onClick={() => mark.mutate(tx.hash!)}>Retry recording</button>}
        </div>
      )}
      {reject && (
        <form className="aq-rej" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) rej.mutate(); }}>
          <label className="sr-only" htmlFor={`rj-${w.id}`}>Reason</label>
          <input id={`rj-${w.id}`} className="input" placeholder="Reason the user will see" value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} />
          <button className="key key-sm" disabled={!reason.trim() || rej.isPending}>{rej.isPending ? "Rejecting" : "Reject & return funds"}</button>
          {rej.error && <p className="note bad" role="alert">{(rej.error as Error).message}</p>}
        </form>
      )}
    </li>
  );
}

export function AdminView() {
  const { signedIn, address } = useSignedIn();
  const wallet = useCompanyWallet();
  const admin = signedIn && isCompany(address, wallet);
  const ov = useAdminOverview(admin);
  const q = useQuery({ queryKey: ["admin-wd"], queryFn: () => api<{ withdrawals: Q[] }>("/v1/admin/withdrawals?status=queued"), enabled: admin, refetchInterval: 20_000, retry: 0 });
  const list = q.data?.withdrawals ?? [];
  const total = list.reduce((a, w) => a + Number(w.amount), 0);

  if (!admin) {
    return (
      <>
        <PageHead ch="AD" kicker="Desk admin" title="Admin" sub="Withdrawal review and the house's numbers. Usable only when the signed-in wallet is the company wallet." />
        <div className="locked">
          <div className="locked-plate" aria-hidden="true"><span className="locked-key" /></div>
          <div className="locked-b">
            <span className="mono locked-k">KEY SWITCH · LOCKED</span>
            <b>Company wallet only</b>
            <p>This desk opens for <a className="xlink mono" href={explorerAddr(wallet)} target="_blank" rel="noopener noreferrer">{short(wallet, 8, 6)}</a>. {signedIn ? <>You are signed in as <span className="mono">{short(address, 6, 4)}</span>.</> : "Sign in with that wallet to continue."} The API checks the same thing on every request.</p>
            {!signedIn && <SignInKey />}
            <Link className="xlink mono" href="/vault">Public house book →</Link>
          </div>
        </div>
      </>
    );
  }

  const o = ov.data;
  const plate = (k: string, v: string | null | undefined, sub: string) => (
    <div className="desk-slot on"><span className="mono desk-k">{k}</span>{ov.isLoading ? <Skel w={120} h={36} /> : <b className="desk-v desk-num">{v ?? "—"}</b>}<span className="mono desk-s">{sub}</span></div>
  );
  return (
    <>
      <PageHead ch="AD" kicker="Desk admin" title="Admin" sub="Pay sends USDG from this connected company wallet, waits for the receipt, then records the hash. The API verifies the transfer on chain before marking it paid." right={<span className="eqtag eqtag-pink">COMPANY WALLET · SIGNED IN</span>} />
      {ov.isError && <div className="pg-row" style={{ paddingTop: 16 }}><Offline what="Overview unavailable">{(ov.error as Error).message}</Offline></div>}
      <div className="desk desk-4">
        {plate("01 · RESERVES", o ? usdg(o.reserves, 0) : null, "USDG in the company wallet")}
        {plate("02 · LIABILITIES", o ? usdg(o.liabilities, 0) : null, "owed to users")}
        {plate("03 · FREE", o ? usdg(o.freeReserves, 0) : null, "reserves − liabilities")}
        {plate("04 · USERS", o ? fmtInt(o.users) : null, `reserved profit ${o ? usdg(o.reservedProfit, 0) : "—"}`)}
      </div>
      <div className="pg-g g-84">
        <Section n="A" title="Withdrawal queue" aside={<span className="mono">{list.length} queued · {usdg(total)} USDG</span>}>
          {q.isLoading ? <div style={{ paddingTop: 14 }}><Skel w="100%" h={60} /></div>
            : q.isError ? <div style={{ paddingTop: 14 }}><Offline what="Queue unavailable">{(q.error as Error).message}</Offline></div>
            : list.length === 0 ? <div className="standby"><span className="standby-code mono">CLEAR</span><b>Queue is empty</b><p>No withdrawals waiting for review.</p></div>
            : <ul className="aq">{list.map((w) => <PayRow key={w.id} w={w} />)}</ul>}
        </Section>
        <div>
          <Section n="B" title="Fees by bucket">
            {!o ? <Skel w="100%" h={40} /> : o.fees.length === 0 ? <p className="muted-sm" style={{ paddingTop: 14 }}>No fees collected yet.</p> : (
              <dl className="specs">{o.fees.map((f) => <div key={f.bucket} className="spec"><dt>{f.bucket}</dt><span className="spec-dots" aria-hidden="true" /><dd>{usdg(f.amount)}</dd></div>)}</dl>
            )}
          </Section>
          <Section n="C" title="Open interest" aside={<span className="mono">base units</span>}>
            {!o ? <Skel w="100%" h={40} /> : o.openInterest.length === 0 ? <p className="muted-sm" style={{ paddingTop: 14 }}>No open positions.</p> : (
              <dl className="specs">{o.openInterest.map((x) => <div key={x.marketId} className="spec"><dt>{x.marketId}</dt><span className="spec-dots" aria-hidden="true" /><dd><span className="t-ok">L {x.long}</span> · <span className="t-bad">S {x.short}</span> <span className="t-muted">{x.marketId.split("-")[0]}</span></dd></div>)}</dl>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
