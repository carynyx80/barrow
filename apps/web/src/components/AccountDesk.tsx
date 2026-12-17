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
import { Lbl, Roll } from "./hw";
import { ClosedPositions, OpenPositions } from "./Positions";
import { CopyKey, QR } from "./QR";
import { SignInKey } from "./SignInKey";
import { Custodial, Offline, PageHead, Section, Skel } from "./ui";

const amountOk = (s: string) => /^\d+(\.\d{1,6})?$/.test(s.trim()) && Number(s) > 0;

/** Confirmation counter: one LED per block, lit as the chain buries the deposit. */
function Confs({ n, of }: { n: number; of: number }) {
  const segs = Math.max(1, Math.min(of, 30));
  const lit = Math.min(segs, Math.round((Math.min(n, of) / Math.max(1, of)) * segs));
  return (
    <span className="confs" role="meter" aria-valuemin={0} aria-valuemax={of} aria-valuenow={Math.min(n, of)} aria-label={`${n} of ${of} confirmations`}>
      <span className="confs-segs" aria-hidden="true">{Array.from({ length: segs }, (_, i) => <i key={i} className={i < lit ? "on" : ""} />)}</span>
      <span className="mono">{Math.min(n, of)}/{of}</span>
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
        else setNotifyErr(e instanceof ApiError ? e.message : "The API has not picked this transfer up yet. It still credits once the watcher sees it.");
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
    <section className="dep" aria-labelledby="dep-h">
      <div className="sect-h"><h2 id="dep-h"><span className="sect-n mono">B</span>Deposit</h2><span className="sect-aside mono">USDG · chain {info.data?.chainId ?? robinhoodChain.id} · {need} confirmations</span></div>
      <div className="dep-g">
        <div className="dep-qr">
          <QR value={wallet} label={`QR code of the Squawk company wallet address ${wallet}`} />
          <span className="mono dep-qr-c">ADDRESS ONLY · USDG ON ROBINHOOD CHAIN</span>
        </div>
        <div className="dep-b">
          <Lbl>Squawk company wallet</Lbl>
          <code className="dep-addr mono">{wallet}</code>
          <div className="dep-k">
            <CopyKey value={wallet} label="Copy address" />
            <a className="key key-ghost key-sm" href={explorerAddr(wallet)} target="_blank" rel="noopener noreferrer">Explorer<span className="sr-only"> (opens in a new tab)</span></a>
          </div>
          <ul className="dep-rules">
            <li>Send <b>USDG only</b> ({short(USDG.address, 6, 4)}). Other tokens are not credited.</li>
            <li>Credits the address that sent it, after {need} confirmations. Minimum {min} USDG.</li>
            <li>Funds sit in Squawk&apos;s company wallet. Squawk holds them for you.</li>
          </ul>
        </div>
      </div>

      <form className="dep-send" onSubmit={(e) => { e.preventDefault(); if (amountOk(amt) && !belowMin) { setTracked(null); void tx.send(wallet, amt); } }}>
        <div className="mfield">
          <label htmlFor="dep-amt" className="mfield-h"><Lbl>Send USDG from this wallet</Lbl><span className="mono">to {short(wallet, 6, 4)}</span></label>
          <div className="mfield-row mfield-sm">
            <span className="mfield-cur" aria-hidden="true">$</span>
            <input id="dep-amt" className="mfield-in" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
            <span className="mono t-muted">USDG</span>
          </div>
        </div>
        {!isConnected ? <SignInKey block label="Connect wallet" /> : (
          <button className="key key-pink key-block" disabled={!amountOk(amt) || belowMin || busy}>
            {tx.phase === "switching" ? "Switching to Robinhood Chain…" : tx.phase === "signing" ? "Confirm in your wallet…" : amountOk(amt) ? `Send ${usdg(amt)} USDG` : "Send USDG"}
          </button>
        )}
        {belowMin && <p className="note warn">Minimum deposit is {min} USDG.</p>}
        {tx.error && <p className="note bad" role="alert">{tx.error}</p>}
        {!signedIn && isConnected && <p className="mono t-muted dep-fine">You can send now and sign in later: the deposit credits the sending address either way.</p>}
      </form>

      {tx.hash && (
        <div className={`dep-track ${credited ? "done" : ""}`} role="status" aria-live="polite">
          <div className="dep-track-h">
            <span className="mono">{credited ? "CREDITED" : live ? "CONFIRMING" : "BROADCAST"}</span>
            <a className="xlink mono" href={explorerTx(tx.hash)} target="_blank" rel="noopener noreferrer">{short(tx.hash, 10, 6)}</a>
          </div>
          {live ? <Confs n={live.confirmations} of={need} /> : <p className="mono t-muted">Waiting for the API to see the transaction…</p>}
          <p className="dep-track-p">{credited ? <>Added {usdg(live?.amount)} USDG to your balance.</> : <>Your balance updates by itself once the transfer has {need} confirmations. You can leave this page.</>}</p>
          {notifyErr && <p className="note warn">{notifyErr}</p>}
        </div>
      )}
    </section>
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
  const queued = (acct.data?.withdrawals ?? []).filter((w) => w.status === "queued");
  return (
    <section className="wd" aria-labelledby="wd-h">
      <div className="sect-h"><h2 id="wd-h"><span className="sect-n mono">C</span>Withdraw</h2><span className="sect-aside mono">paid from the company wallet after review</span></div>
      {!signedIn ? (
        <div className="standby"><span className="standby-code mono">LOCKED</span><b>Sign in to withdraw</b><p>Withdrawals are paid only to the wallet you sign in with.</p><SignInKey /></div>
      ) : (
        <>
          <form className="wd-f" onSubmit={(e) => { e.preventDefault(); if (amountOk(amt) && !over) req.mutate(amt.trim()); }}>
            <div className="mfield">
              <label htmlFor="wd-amt" className="mfield-h"><Lbl>Amount</Lbl><button type="button" className="mono wd-max" onClick={() => setAmt(acct.data?.balance ?? "")} disabled={!acct.data}>Max {usdg(acct.data?.balance)}</button></label>
              <div className="mfield-row mfield-sm">
                <span className="mfield-cur" aria-hidden="true">$</span>
                <input id="wd-amt" className="mfield-in" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
                <span className="mono t-muted">USDG</span>
              </div>
            </div>
            <dl className="wd-to mono"><dt>Pays to</dt><dd><a className="xlink" href={explorerAddr(address!)} target="_blank" rel="noopener noreferrer">{short(address, 8, 6)}</a></dd></dl>
            <button className="key key-block" disabled={!amountOk(amt) || over || Number(amt) < 1 || req.isPending}>{req.isPending ? "Queuing…" : "Request withdrawal"}</button>
            {over && <p className="note warn">More than your free balance ({usdg(acct.data?.balance)} USDG).</p>}
            {amountOk(amt) && Number(amt) < 1 && <p className="note warn">Minimum withdrawal is 1 USDG.</p>}
            {req.error && <p className="note bad" role="alert">{(req.error as Error).message}</p>}
            <p className="mono t-muted wd-fine">The amount moves to held at once. A person reviews it and pays it from the company wallet; the transaction hash appears below. Cancel any time while it is queued.</p>
          </form>
          <ul className="wd-q" aria-label="Queued withdrawals">
            {queued.map((w) => (
              <li key={w.id}>
                <span className="wd-st mono">QUEUED</span>
                <b className="mono">{usdg(w.amount)} USDG</b>
                <span className="mono t-muted">{fmtAgo(w.createdAt)}</span>
                <button className="key key-ghost key-sm" disabled={cancel.isPending} onClick={() => cancel.mutate(w.id)}>Cancel</button>
              </li>
            ))}
          </ul>
          {cancel.error && <p className="note bad" role="alert">{(cancel.error as Error).message}</p>}
        </>
      )}
    </section>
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
      <table className="tbl ledg">
        <caption className="sr-only">Deposits and withdrawals</caption>
        <thead><tr><th scope="col">Dir.</th><th scope="col" className="r">Amount</th><th scope="col">Status</th><th scope="col">Transaction</th><th scope="col" className="r">When</th></tr></thead>
        <tbody>
          {!acct.signedIn ? <tr><td colSpan={5} className="etbl-none"><span className="mono">LOCKED</span>Sign in to see deposits and withdrawals.</td></tr>
            : acct.isLoading ? <tr><td colSpan={5}><Skel w="100%" h={14} /></td></tr>
            : rows.length === 0 ? <tr><td colSpan={5} className="etbl-none"><span className="mono">NONE</span>No deposits or withdrawals yet.</td></tr>
            : rows.map((r) => (
              <tr key={r.k + r.id}>
                <td><span className={`ledg-d mono ${r.k === "IN" ? "in" : "out"}`}>{r.k}</span></td>
                <td className={`r mono ${r.k === "IN" ? "t-ok" : ""}`}>{r.k === "IN" ? "+" : "−"}{usdg(r.amount)}</td>
                <td className={`mono ${r.status === "rejected" || r.status === "orphaned" ? "t-bad" : r.status === "pending" || r.status === "queued" ? "t-warn" : "t-muted"}`}>{r.status.toUpperCase()}{r.note ? <span className="t-muted"> · {r.note}</span> : null}</td>
                <td className="mono">{r.tx ? <a className="addr" href={explorerTx(r.tx)} target="_blank" rel="noopener noreferrer">{short(r.tx, 10, 6)}</a> : <span className="t-muted">{r.k === "OUT" && r.status === "queued" ? "awaiting payment" : "—"}</span>}</td>
                <td className="r mono t-muted">{fmtAgo(r.at)}</td>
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
  const slot = (k: string, v: string | null | undefined, sub: string, tone?: string, roll = false) => (
    <div className={`desk-slot ${signedIn ? "on" : "empty"}`}>
      <span className="mono desk-k">{k}</span>
      {!signedIn ? <b className="desk-v none">—</b> : acct.isLoading ? <Skel w={140} h={40} /> : acct.isError ? <b className="desk-v none">No signal</b>
        : <b className={`desk-v desk-num ${tone ?? ""}`}>{roll && v ? <Roll value={usdg(v)} /> : v ?? "—"}</b>}
      <span className="mono desk-s">{sub}</span>
    </div>
  );
  return (
    <>
      <PageHead ch="ME" kicker="Account desk" title="Portfolio" sub="Your USDG balance on Squawk's books. Deposits go to the company wallet and credit here; trades settle at live Chainlink index prices; withdrawals are paid from the company wallet after review." right={<Custodial />} />
      <div className="desk desk-4">
        {slot("01 · FREE BALANCE", d?.balance, "USDG · ready to trade", undefined, true)}
        {slot("02 · HELD", d ? usdg(d.held) : null, "margin in positions + queued withdrawals")}
        {slot("03 · EQUITY", d ? usdg(d.equity) : null, "balance + held + unrealized")}
        {slot("04 · UNREALIZED", d ? signedUsdg(d.unrealizedPnl) : null, "open positions at index now", pnl === null ? "" : pnl >= 0 ? "t-ok" : "t-bad")}
      </div>
      {!signedIn && (
        <div className="acct-gate">
          <span className="mono acct-gate-k">{isConnected ? "WALLET PATCHED · NOT SIGNED IN" : "NO WALLET"}</span>
          <p>{isConnected ? <>Sign in with <span className="mono">{short(address, 6, 4)}</span> to open your account. It costs nothing and moves no funds.</> : "Connect a wallet, then sign in. Your account is created the first time you deposit or sign in."}</p>
          <SignInKey />
        </div>
      )}
      {signedIn && acct.isError && <div className="pg-row" style={{ paddingTop: 16 }}><Offline what="Account offline">Balances come from the Squawk API, which is unreachable. Nothing is estimated.</Offline></div>}
      <div className="pg-g acct-g">
        <DepositPanel />
        <WithdrawPanel />
      </div>
      <Section n="D" title="Open positions" aside={<Link className="xlink mono" href="/trade/BTC-USD">Open a trade</Link>}>
        <OpenPositions />
      </Section>
      <div className="pg-g">
        <Section n="E" title="Closed positions" aside={<span className="mono">realized at the index</span>}><ClosedPositions /></Section>
        <Section n="F" title="Deposits & withdrawals" aside={<span className="mono">with transaction links</span>}><Ledger /></Section>
      </div>
    </>
  );
}
