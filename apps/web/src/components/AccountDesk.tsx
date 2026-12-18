"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { companyWallet, robinhoodChain } from "@squawk/config";
import { ApiError, del, post, type Deposit, type Withdrawal } from "@/lib/api";
import { signedUsdg, usdg, useAccountData, useDepositInfo } from "@/lib/account";
import { useSignedIn } from "@/lib/auth";
import { useUsdgTransfer, USDG } from "@/lib/usdg";
import { explorerAddr, explorerTx } from "@/lib/runtime";
import { fmtAgo, short, toMs } from "@/lib/format";
import { audio } from "@/lib/audio";
import { BigNum, Spec, SpecSheet } from "./hw";
import { ClosedPositions, OpenPositions } from "./Positions";
import { CopyKey, QR } from "./QR";
import { SignInKey } from "./SignInKey";
import { Custodial, Offline, PageHead, Section, Skel } from "./ui";

const amountOk = (s: string) => /^\d+(\.\d{1,6})?$/.test(s.trim()) && Number(s) > 0;

/** Confirmation counter: a plain bar that fills as the chain buries the deposit. */
function Confs({ n, of }: { n: number; of: number }) {
  const v = Math.min(n, of);
  return (
    <span className="confs">
      <progress max={of} value={v} aria-label={`${v} of ${of} confirmations`} />
      <span className="mono">{v} of {of} confirmations</span>
    </span>
  );
}

function DepositPanel() {
  const info = useDepositInfo();
  const acct = useAccountData();
  const qc = useQueryClient();
  const { isConnected } = useAccount();
  const { signedIn } = useSignedIn();
  const tx = useUsdgTransfer();
  const [amt, setAmt] = useState("");
  const [tracked, setTracked] = useState<Deposit | null>(null);
  const [notifyErr, setNotifyErr] = useState<string | null>(null);
  const wallet = (info.data?.companyWallet ?? companyWallet) as `0x${string}`;
  const need = info.data?.confirmations ?? 20;
  const min = info.data?.minDeposit ?? "1";
  const tries = useRef(0);

  // Tell the API about the transaction, then keep nudging until it has a record of it.
  useEffect(() => {
    if (!tx.hash) return;
    let stop = false; tries.current = 0;
    const go = async () => {
      if (stop) return;
      try {
        const d = await post<Deposit>("/v1/deposits/notify", { txHash: tx.hash });
        if (!stop) { setTracked(d); setNotifyErr(null); void qc.invalidateQueries({ queryKey: ["account"] }); }
      } catch (e) {
        if (stop) return;
        if (e instanceof ApiError && e.status === 401) { setNotifyErr("Sign in to follow this deposit here. It credits the sending address automatically either way."); return; }
        if (e instanceof ApiError && /no usdg transfer/i.test(e.message)) { setNotifyErr(e.message); return; }
        if (++tries.current < 20) setTimeout(go, 6000);
        else setNotifyErr(e instanceof ApiError ? e.message : "Barrow has not seen this transfer yet. It is credited automatically once it is confirmed on chain.");
      }
    };
    void go();
    return () => { stop = true; };
  }, [tx.hash, qc]);

  const live = tracked ? acct.data?.deposits.find((d) => d.id === tracked.id || d.txHash.toLowerCase() === tracked.txHash.toLowerCase()) ?? tracked : null;
  const credited = live?.status === "credited";
  useEffect(() => { if (credited) audio.play("chime"); }, [credited]);
  useEffect(() => {
    if (!live || credited) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ["account"] }), 5000);
    return () => clearInterval(t);
  }, [live, credited, qc]);

  const busy = tx.phase === "switching" || tx.phase === "signing";
  const belowMin = amountOk(amt) && Number(amt) < Number(min);
  return (
    <Section n="2" title="Deposit" id="dep-h" className="dep" aside={<span>USDG · chain {info.data?.chainId ?? robinhoodChain.id} · {need} confirmations</span>}>
      <div className="dep-g" id="deposit">
        <div className="dep-qr">
          <QR value={wallet} label={`QR code of the Barrow company wallet address ${wallet}`} />
          <span className="cap">Address only · USDG on Robinhood Chain</span>
        </div>
        <div className="dep-b">
          <span className="lbl">Barrow company wallet</span>
          <code className="dep-addr mono">{wallet}</code>
          <div className="btnrow">
            <CopyKey value={wallet} label="Copy address" />
            <a className="btn btn-sm" href={explorerAddr(wallet)} target="_blank" rel="noopener noreferrer">Explorer<span className="sr-only"> (opens in a new tab)</span></a>
          </div>
          <ul className="rules-l">
            <li>Send <b>USDG only</b> ({short(USDG.address, 6, 4)}). Other tokens are not credited.</li>
            <li>Credits the address that sent it, after {need} confirmations. Minimum {min} USDG.</li>
            <li>Funds sit in Barrow&apos;s company wallet. Barrow holds them for you.</li>
          </ul>
        </div>
      </div>

      <form className="dep-send" onSubmit={(e) => { e.preventDefault(); if (amountOk(amt) && !belowMin) { setTracked(null); void tx.send(wallet, amt); } }}>
        <div className="tf-head"><label htmlFor="dep-amt" className="tf-n">Send USDG from this wallet</label><span className="tf-aux">to <span className="mono">{short(wallet, 6, 4)}</span></span></div>
        <div className="amt amt-sm">
          <span className="amt-cur" aria-hidden="true">$</span>
          <input id="dep-amt" className="amt-in" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
          <span className="amt-u">USDG</span>
        </div>
        {!isConnected ? <SignInKey block label="Connect wallet" /> : (
          <button className="btn btn-primary btn-block" disabled={!amountOk(amt) || belowMin || busy}>
            {tx.phase === "switching" ? "Switching to Robinhood Chain…" : tx.phase === "signing" ? "Confirm in your wallet…" : amountOk(amt) ? `Send ${usdg(amt)} USDG` : "Send USDG"}
          </button>
        )}
        {belowMin && <p className="note warn">Minimum deposit is {min} USDG.</p>}
        {tx.error && <p className="note bad" role="alert">{tx.error}</p>}
        {!signedIn && isConnected && <p className="cap">You can send now and sign in later: the deposit credits the sending address either way.</p>}
      </form>

      {tx.hash && (
        <div className={`dep-track ${credited ? "done" : ""}`} role="status" aria-live="polite">
          <div className="dep-track-h">
            <span className="lbl">{credited ? "Credited" : live ? "Confirming" : "Broadcast"}</span>
            <a className="xlink mono" href={explorerTx(tx.hash)} target="_blank" rel="noopener noreferrer">{short(tx.hash, 10, 6)}</a>
          </div>
          {live ? <Confs n={live.confirmations} of={need} /> : <p className="t-muted">Waiting for the transaction to appear on Robinhood Chain…</p>}
          <p>{credited ? <>Added {usdg(live?.amount)} USDG to your balance.</> : <>Your balance updates by itself once the transfer has {need} confirmations. You can leave this page.</>}</p>
          {notifyErr && <p className="note warn">{notifyErr}</p>}
        </div>
      )}
    </Section>
  );
}

function WithdrawPanel() {
  const acct = useAccountData();
  const qc = useQueryClient();
  const { signedIn, address } = useSignedIn();
  const [amt, setAmt] = useState("");
  const req = useMutation({
    mutationFn: (amount: string) => post<Withdrawal>("/v1/withdrawals", { amount }),
    onSuccess: () => { setAmt(""); audio.play("chime"); void qc.invalidateQueries({ queryKey: ["account"] }); },
    onError: () => audio.play("warn"),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => del(`/v1/withdrawals/${encodeURIComponent(id)}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["account"] }),
  });
  const free = Number(acct.data?.balance ?? 0);
  const over = amountOk(amt) && Number(amt) > free;
  const queued = (acct.data?.withdrawals ?? []).filter((w) => w.status === "queued" || w.status === "sending");
  const auto = useDepositInfo().data?.autoPayout ?? null;
  return (
    <Section n="3" title="Withdraw" id="wd-h" className="wd" aside={<span>{auto ? `up to ${usdg(auto.maxPerWithdrawal, 0)} USDG paid automatically` : "paid from the company wallet after review"}</span>}>
      {!signedIn ? (
        <div className="empty"><span className="lbl">Signed out</span><p className="empty-t">Sign in to withdraw.</p><p className="empty-p">Withdrawals are paid only to the wallet you sign in with.</p><SignInKey /></div>
      ) : (
        <>
          <form className="wd-f" onSubmit={(e) => { e.preventDefault(); if (amountOk(amt) && !over) req.mutate(amt.trim()); }}>
            <div className="tf-head"><label htmlFor="wd-amt" className="tf-n">Amount</label><button type="button" className="linkbtn" onClick={() => setAmt(acct.data?.balance ?? "")} disabled={!acct.data}>Max {usdg(acct.data?.balance)}</button></div>
            <div className="amt amt-sm">
              <span className="amt-cur" aria-hidden="true">$</span>
              <input id="wd-amt" className="amt-in" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
              <span className="amt-u">USDG</span>
            </div>
            <SpecSheet><Spec k="Pays to" v={<a className="xlink mono" href={explorerAddr(address!)} target="_blank" rel="noopener noreferrer">{short(address, 8, 6)}</a>} /></SpecSheet>
            <button className="btn btn-block" disabled={!amountOk(amt) || over || Number(amt) < 1 || req.isPending}>{req.isPending ? "Queuing…" : "Request withdrawal"}</button>
            {over && <p className="note warn">More than your free balance ({usdg(acct.data?.balance)} USDG).</p>}
            {amountOk(amt) && Number(amt) < 1 && <p className="note warn">Minimum withdrawal is 1 USDG.</p>}
            {req.error && <p className="note bad" role="alert">{(req.error as Error).message}</p>}
            <p className="cap">{auto
              ? <>The amount moves to held at once. Withdrawals up to {usdg(auto.maxPerWithdrawal, 0)} USDG are sent automatically within a minute or two once your first deposit is {auto.minAccountAgeH} h old; larger ones are reviewed by a person. The transaction hash appears in the ledger below. Cancel any time while it is queued.</>
              : <>The amount moves to held at once. A person reviews it and pays it from the company wallet; the transaction hash appears in the ledger below. Cancel any time while it is queued.</>}</p>
          </form>
          {queued.length > 0 && (
            <ul className="wd-q" aria-label="Queued withdrawals">
              {queued.map((w) => (
                <li key={w.id}>
                  <span className="lbl t-warn">{w.status === "sending" ? "Sending" : "Queued"}</span>
                  <b className="mono">{usdg(w.amount)} USDG</b>
                  <span className="t-muted">{fmtAgo(w.createdAt)}</span>
                  {w.status === "sending"
                    ? (w.txHash ? <a className="addr mono" href={explorerTx(w.txHash)} target="_blank" rel="noopener noreferrer">{short(w.txHash, 8, 4)}</a> : null)
                    : <button className="btn btn-sm" disabled={cancel.isPending} onClick={() => cancel.mutate(w.id)}>Cancel</button>}
                </li>
              ))}
            </ul>
          )}
          {cancel.error && <p className="note bad" role="alert">{(cancel.error as Error).message}</p>}
        </>
      )}
    </Section>
  );
}

function Ledger() {
  const acct = useAccountData();
  const rows = useMemo(() => {
    const d = (acct.data?.deposits ?? []).map((x) => ({ k: "IN" as const, id: x.id, amount: x.amount, status: x.status, tx: x.txHash as string | null, at: x.createdAt, note: x.status === "pending" ? `${x.confirmations} conf.` : "" }));
    const w = (acct.data?.withdrawals ?? []).map((x) => ({ k: "OUT" as const, id: x.id, amount: x.amount, status: x.status === "rejected" && /cancelled by owner/i.test(x.reason ?? "") ? "cancelled" : x.status, tx: x.txHash, at: x.createdAt, note: x.status === "rejected" && !/cancelled by owner/i.test(x.reason ?? "") ? x.reason ?? "" : "" }));
    return [...d, ...w].sort((a, b) => toMs(b.at) - toMs(a.at));
  }, [acct.data]);
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl ledg stack">
        <caption className="sr-only">Deposits and withdrawals</caption>
        <thead><tr><th scope="col">Dir.</th><th scope="col" className="r">Amount</th><th scope="col">Status</th><th scope="col">Transaction</th><th scope="col" className="r">When</th></tr></thead>
        <tbody>
          {!acct.signedIn ? <tr><td colSpan={5} className="tnone">Sign in to see deposits and withdrawals.</td></tr>
            : acct.isLoading ? <tr><td colSpan={5}><Skel w="100%" h={14} /></td></tr>
            : rows.length === 0 ? <tr><td colSpan={5} className="tnone">No deposits or withdrawals yet.</td></tr>
            : rows.map((r) => (
              <tr key={r.k + r.id}>
                <td data-label="Dir."><span className="lbl">{r.k === "IN" ? "In" : "Out"}</span></td>
                <td data-label="Amount" className={`r mono ${r.k === "IN" ? "t-ok" : ""}`}>{r.k === "IN" ? "+" : "−"}{usdg(r.amount)}</td>
                <td data-label="Status" className={`${r.status === "rejected" || r.status === "orphaned" ? "t-bad" : r.status === "pending" || r.status === "queued" || r.status === "sending" ? "t-warn" : "t-muted"}`}>{r.status}{r.note ? <span className="t-muted"> · {r.note}</span> : null}</td>
                <td data-label="Transaction" className="mono">{r.tx ? <a className="addr" href={explorerTx(r.tx)} target="_blank" rel="noopener noreferrer">{short(r.tx, 10, 6)}</a> : <span className="t-muted">{r.k === "OUT" && r.status === "queued" ? "awaiting payment" : "none"}</span>}</td>
                <td data-label="When" className="r mono t-muted">{fmtAgo(r.at)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

export function AccountDesk() {
  const acct = useAccountData();
  const { signedIn, address } = useSignedIn();
  const { isConnected } = useAccount();
  const d = acct.data;
  const pnl = d ? Number(d.unrealizedPnl) : null;
  const fig = (k: string, v: string | null | undefined, sub: string) => (
    <div className="bal-fig">
      <dt>{k}</dt>
      <dd>{acct.isLoading ? <Skel w={100} h={24} /> : acct.isError ? "Offline" : v ?? "…"}<span className="bal-sub dd-sub">{sub}</span></dd>
    </div>
  );
  return (
    <div className="wrap">
      <PageHead ch="ME" kicker="Account desk" title="Portfolio" sub="Your USDG balance on Barrow's books. Deposits go to the company wallet and credit here; trades settle at live Chainlink index prices; small withdrawals are paid automatically, larger ones after review." right={<Custodial />} />
      {signedIn ? (
        <section className="balblock" aria-labelledby="bal-h">
          <div className="bal-main">
            <h2 id="bal-h" className="bal-k">Free balance</h2>
            <p className="bal-v">{acct.isLoading ? <Skel w={260} h={72} /> : acct.isError ? "Offline" : d ? <BigNum value={d.balance} max={2} /> : "…"}</p>
            <p className="bal-sub">USDG · ready to trade · <span className="mono">{short(address, 6, 4)}</span></p>
          </div>
          <dl className="bal-figs">
            {fig("Held", d ? usdg(d.held) : null, "margin in positions and queued withdrawals")}
            {fig("Equity", d ? usdg(d.equity) : null, "balance + held + unrealized")}
            {fig("Unrealized", d ? signedUsdg(d.unrealizedPnl) : null, pnl === null ? "open positions at the index" : pnl >= 0 ? "in profit at the index now" : "in loss at the index now")}
          </dl>
        </section>
      ) : (
        <section className="balblock acct-gate" aria-labelledby="bal-h">
          <div className="bal-main">
            <h2 id="bal-h" className="bal-k">{isConnected ? "Wallet connected · not signed in" : "No wallet connected"}</h2>
            <p className="bal-msg">{isConnected ? <>Sign in with <span className="mono">{short(address, 6, 4)}</span> to open your account. It costs nothing and moves no funds.</> : "Connect a wallet, then sign in. Your account is created the first time you deposit or sign in."}</p>
            <SignInKey onBrand />
          </div>
        </section>
      )}
      {signedIn && acct.isError && <Offline what="Account offline">Your balance can't be loaded right now. Nothing is estimated; try again in a moment.</Offline>}
      <div className="cols cols-7-5">
        <DepositPanel />
        <WithdrawPanel />
      </div>
      <Section n="4" title="Open positions" id="open-h" aside={<Link className="xlink" href="/trade/BTC-USD">Open a trade</Link>}>
        <OpenPositions />
      </Section>
      <div className="cols cols-6-6">
        <Section n="5" title="Closed positions" id="closed-h" aside={<span>realized at the index</span>}><ClosedPositions /></Section>
        <Section n="6" title="Deposits & withdrawals" id="ledg-h" aside={<span>with transaction links</span>}><Ledger /></Section>
      </div>
    </div>
  );
}
