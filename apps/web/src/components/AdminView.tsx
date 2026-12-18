"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, type PayoutOverview, type Withdrawal } from "@/lib/api";
import { isCompany, usdg, useAdminOverview, useCompanyWallet } from "@/lib/account";
import { useSignedIn } from "@/lib/auth";
import { useUsdgTransfer } from "@/lib/usdg";
import { explorerAddr, explorerTx } from "@/lib/runtime";
import { fmtAgo, fmtInt, short } from "@/lib/format";
import { audio } from "@/lib/audio";
import { Spec, SpecSheet } from "./hw";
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
    // Take it out of the automatic queue first, so the payout wallet and this wallet cannot both pay it.
    try { await post(`/v1/admin/withdrawals/${encodeURIComponent(w.id)}/hold`, {}); } catch (e) {
      setPaidErr((e as Error).message);
      void qc.invalidateQueries({ queryKey: ["admin-wd"] });
      return;
    }
    const h = await tx.send(w.to as `0x${string}`, w.amount, { waitReceipt: true });
    if (h) mark.mutate(h);
  };
  const phase = tx.phase === "switching" ? "Switching chain…" : tx.phase === "signing" ? "Confirm in wallet…" : tx.phase === "mining" ? "Waiting for receipt…" : mark.isPending ? "Recording…" : null;
  return (
    <li className="aq-row">
      <span className="aq-amt">{usdg(w.amount)}<small> USDG</small></span>
      <span className="aq-to">
        <span className="lbl">To</span>
        <a className="xlink mono" href={explorerAddr(w.to)} target="_blank" rel="noopener noreferrer">{short(w.to, 8, 6)}</a>
        {w.owner && w.owner.toLowerCase() !== w.to.toLowerCase() && <span className="mono t-warn">owner {short(w.owner)}</span>}
      </span>
      <span className="mono t-muted aq-when">{fmtAgo(w.createdAt)}</span>
      {w.autoNote && <p className="aq-tx body-s t-muted">{w.autoNote}</p>}
      <span className="aq-act">
        <button className="btn btn-primary btn-sm" disabled={!!phase} onClick={() => void pay()}>{phase ?? "Pay"}</button>
        <button className="btn btn-sm" aria-expanded={reject} onClick={() => setReject((r) => !r)}>Reject</button>
      </span>
      {tx.hash && <p className="aq-tx mono">tx <a className="xlink" href={explorerTx(tx.hash)} target="_blank" rel="noopener noreferrer">{short(tx.hash, 10, 6)}</a>{mark.isSuccess ? " · recorded paid" : ""}</p>}
      {(tx.error || paidErr) && (
        <div className="aq-err">
          <p className="note bad" role="alert">{tx.error ?? paidErr}</p>
          {tx.hash && paidErr && <button className="btn btn-sm" onClick={() => mark.mutate(tx.hash!)}>Retry recording</button>}
        </div>
      )}
      {reject && (
        <form className="aq-rej" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) rej.mutate(); }}>
          <label className="sr-only" htmlFor={`rj-${w.id}`}>Reason</label>
          <input id={`rj-${w.id}`} className="input" placeholder="Reason the user will see" value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} />
          <button className="btn btn-sm" disabled={!reason.trim() || rej.isPending}>{rej.isPending ? "Rejecting" : "Reject & return funds"}</button>
          {rej.error && <p className="note bad" role="alert">{(rej.error as Error).message}</p>}
        </form>
      )}
    </li>
  );
}

function PayoutPanel({ p }: { p: PayoutOverview }) {
  return (
    <Section n="4" title="Payout wallet" id="po-h" aside={<span className={p.enabled ? "t-ok" : "t-warn"}>{p.enabled ? "automatic payouts on" : "off"}</span>}>
      {!p.address ? (
        <p className="body-s">Off: {p.reason}. Every withdrawal waits here for manual payment.</p>
      ) : (
        <>
          <SpecSheet>
            <Spec k="Address" v={<a className="xlink mono" href={explorerAddr(p.address)} target="_blank" rel="noopener noreferrer">{short(p.address, 8, 6)}</a>} />
            <Spec k="USDG" v={usdg(p.usdg)} />
            <Spec k="ETH (gas)" v={<span className={p.eth !== null && Number(p.eth) < Number(p.minGasEth) ? "t-bad" : undefined}>{p.eth ?? "No read"}</span>} />
            <Spec k="Per withdrawal" v={`≤ ${usdg(p.maxPerWithdrawal, 0)} USDG`} />
            <Spec k="Last 24 h" v={`${usdg(p.paidLast24h)} / ${usdg(p.dailyLimit, 0)} USDG`} />
            <Spec k="Account age" v={`first deposit ≥ ${p.minAccountAgeH} h`} />
            <Spec k="In flight" v={String(p.sending)} />
            <Spec k="Worker" v={p.lastError ? <span className="t-bad">{p.lastError}</span> : p.lastTickAt ? `ran ${fmtAgo(p.lastTickAt)}` : "not run yet"} />
          </SpecSheet>
          <p className="body-s">Top it up by sending USDG and a little ETH on Robinhood Chain to this address from the company wallet. Its USDG counts toward reserves.</p>
        </>
      )}
    </Section>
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
      <div className="wrap">
        <PageHead ch="AD" kicker="Desk admin" title="Admin" sub="Withdrawal review and the house's numbers. Usable only when the signed-in wallet is the company wallet." />
        <section className="balblock locked" aria-labelledby="lock-h">
          <div className="bal-main">
            <h2 id="lock-h" className="bal-k">Locked · company wallet only</h2>
            <p className="bal-msg">This desk opens for <a className="xlink-onbrand mono" href={explorerAddr(wallet)} target="_blank" rel="noopener noreferrer">{short(wallet, 8, 6)}</a>. {signedIn ? <>You are signed in as <span className="mono">{short(address, 6, 4)}</span>.</> : "Sign in with that wallet to continue."} Barrow checks the same thing on every request.</p>
            <p className="btnrow">{!signedIn && <SignInKey onBrand />}<Link className="btn btn-onbrand-ghost btn-sm" href="/vault">Public house book</Link></p>
          </div>
        </section>
      </div>
    );
  }

  const o = ov.data;
  const fig = (k: string, v: string | null | undefined, sub: string) => (
    <div className="bal-fig"><dt>{k}</dt><dd>{ov.isLoading ? <Skel w={120} h={30} /> : v ?? "…"}<span className="bal-sub dd-sub">{sub}</span></dd></div>
  );
  return (
    <div className="wrap">
      <PageHead ch="AD" kicker="Desk admin" title="Admin" sub="Withdrawals within the automatic limits are paid by the payout wallet within seconds. Pay sends USDG from this connected company wallet, waits for the receipt, then records the hash. The API verifies the transfer on chain before marking it paid." right={<span className="tag tag-brand">Company wallet · signed in</span>} />
      {ov.isError && <Offline what="Overview unavailable">{(ov.error as Error).message}</Offline>}
      <section className="balblock" aria-label="House figures">
        <div className="bal-main">
          <h2 className="bal-k">Withdrawals waiting</h2>
          <p className="bal-v"><span className="bignum">{q.isLoading ? "…" : list.length}</span></p>
          <p className="bal-sub">{usdg(total)} USDG queued for review</p>
        </div>
        <dl className="bal-figs bal-figs-4">
          {fig("Reserves", o ? usdg(o.reserves, 0) : null, "company + payout wallets")}
          {fig("Liabilities", o ? usdg(o.liabilities, 0) : null, "owed to users")}
          {fig("Free", o ? usdg(o.freeReserves, 0) : null, "reserves − liabilities")}
          {fig("Users", o ? fmtInt(o.users) : null, `reserved profit ${o ? usdg(o.reservedProfit, 0) : "…"}`)}
        </dl>
      </section>
      <div className="cols cols-8-4">
        <Section n="1" title="Withdrawal queue" id="aq-h" aside={<span>{list.length} queued · {usdg(total)} USDG</span>}>
          {q.isLoading ? <Skel w="100%" h={60} />
            : q.isError ? <Offline what="Queue unavailable">{(q.error as Error).message}</Offline>
            : list.length === 0 ? <div className="empty"><span className="lbl">Clear</span><p className="empty-t">The queue is empty.</p><p className="empty-p">No withdrawals waiting for review.</p></div>
            : <ul className="aq">{list.map((w) => <PayRow key={w.id} w={w} />)}</ul>}
        </Section>
        <div>
          <Section n="2" title="Fees by bucket" id="fees-h">
            {!o ? <Skel w="100%" h={40} /> : o.fees.length === 0 ? <p className="body-s">No fees collected yet.</p> : (
              <SpecSheet>{o.fees.map((f) => <Spec key={f.bucket} k={f.bucket} v={usdg(f.amount)} />)}</SpecSheet>
            )}
          </Section>
          <Section n="3" title="Open interest" id="aoi-h" aside={<span>base units</span>}>
            {!o ? <Skel w="100%" h={40} /> : o.openInterest.length === 0 ? <p className="body-s">No open positions.</p> : (
              <SpecSheet>{o.openInterest.map((x) => <Spec key={x.marketId} k={x.marketId} v={<><span className="t-ok">L {x.long}</span> · <span className="t-bad">S {x.short}</span> <span className="t-muted">{x.marketId.split("-")[0]}</span></>} />)}</SpecSheet>
            )}
          </Section>
          {o?.payout && <PayoutPanel p={o.payout} />}
        </div>
      </div>
    </div>
  );
}
