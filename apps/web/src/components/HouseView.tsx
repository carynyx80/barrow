"use client";
import Link from "next/link";
import { params } from "@squawk/config";
import { isCompany, usdg, useAdminOverview, useCompanyWallet, useReserves } from "@/lib/account";
import { useSignedIn } from "@/lib/auth";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtInt, short } from "@/lib/format";
import { FaderGauge, Gauge, Plate } from "./Previews";
import { Spec, SpecSheet } from "./hw";
import { Custodial, Offline, PageHead, Section, Skel } from "./ui";

const num = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

export function HouseView() {
  const r = useReserves();
  const { signedIn, address } = useSignedIn();
  const wallet = useCompanyWallet();
  const admin = signedIn && isCompany(address, wallet);
  const ov = useAdminOverview(admin);
  const d = r.data;
  const reserves = num(d?.reservesUsdg), liab = num(d?.liabilities), free = num(d?.freeReserves), reserved = num(d?.reservedProfit);
  const cover = reserves !== null && liab !== null && liab > 0 ? reserves / liab : null;
  const util = reserved !== null && free !== null && reserved + free > 0 ? Math.round((reserved / (reserved + free)) * 100) : reserved === 0 ? 0 : null;
  const note = r.isError ? "API offline" : r.isLoading ? "reading" : "live";
  const oi = ov.data?.openInterest ?? [];
  const oiMax = (id: string) => { const o = oi.find((x) => x.marketId === id); return Math.max(Number(o?.long ?? 0), Number(o?.short ?? 0)) || 1; };
  return (
    <>
      <PageHead ch="07" kicker="Counterparty" title="House book" sub="Squawk's house takes the other side of every trade. Reserves are the live USDG balance of the company wallet; liabilities are every user balance plus what is owed on open positions. New risk is refused when reserved profit would not fit."
        right={<Custodial />} meta={d?.checkedAt ? <span className="mono t-muted">read {fmtAgo(d.checkedAt)}{d.block ? ` · block ${fmtInt(d.block)}` : ""}</span> : null} />
      {r.isError && <div className="pg-row"><Offline what="Reserves offline">The house book is read from the chain and the ledger by the Squawk API, which is unreachable. Every instrument rests at zero rather than guess.</Offline></div>}
      <div className="panel">
        <div className="panel-main">
          <Gauge label="Coverage" unit="reserves ÷ liabilities" value={cover} max={2} readout={cover === null ? "—" : `${cover.toFixed(2)}×`} note={note} />
          <Gauge label="Free reserves" unit="USDG" value={free !== null && reserves ? Math.max(0, free) / reserves : null} readout={free === null ? "—" : usdg(free, 0)} note={note} />
          <FaderGauge label="Reserved / free" capPct={80} capLabel="80% LIMIT" value={util} />
        </div>
        <div className="panel-plates">
          <Plate k="Reserves" v={r.isLoading ? <Skel w={120} h={30} /> : reserves === null ? null : usdg(reserves, 0)} sub="USDG · company wallet balanceOf" />
          <Plate k="Liabilities" v={r.isLoading ? <Skel w={120} h={30} /> : liab === null ? null : usdg(liab, 0)} sub="USDG · balances + held + owed" />
          <Plate k="Free reserves" v={r.isLoading ? <Skel w={120} h={30} /> : free === null ? null : usdg(free, 0)} sub="USDG · reserves − liabilities" />
          <Plate k="Reserved profit" v={r.isLoading ? <Skel w={120} h={30} /> : reserved === null ? null : usdg(reserved, 0)} sub={`USDG · ${params.profitCapMultiple.value}× margin per position`} />
        </div>
      </div>
      <div className="pg-g g-84">
        <Section n="A" title="Open interest by market" aside={<span className="mono">{admin ? "base units · long vs short" : "published to the desk admin"}</span>}>
          {!admin ? (
            <p className="muted-sm" style={{ paddingTop: 14 }}>Per-market open interest is computed by the engine and shown on the <Link className="xlink" href="/admin">desk admin</Link> page. The totals above are public.</p>
          ) : ov.isLoading ? <div style={{ paddingTop: 14 }}><Skel w="100%" h={60} /></div> : oi.length === 0 ? (
            <p className="muted-sm" style={{ paddingTop: 14 }}>No open interest on any market.</p>
          ) : (
            <ul className="oi">
              {oi.map((o) => {
                const L = Number(o.long), S = Number(o.short);
                return (
                  <li key={o.marketId}>
                    <b className="mono">{o.marketId}</b>
                    <span className="oi-bar" aria-hidden="true"><i className="oi-s" style={{ width: `${(S / oiMax(o.marketId)) * 50}%` }} /><i className="oi-mid" /><i className="oi-l" style={{ width: `${(L / oiMax(o.marketId)) * 50}%` }} /></span>
                    <span className="mono t-bad">S {o.short}</span><span className="mono t-ok">L {o.long}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
        <Section n="B" title="How the house stays good">
          <SpecSheet>
            <Spec k="Custody" v="Squawk company wallet" />
            <Spec k="Wallet" v={<a className="xlink" href={explorerAddr(wallet)} target="_blank" rel="noopener noreferrer">{short(wallet)}</a>} />
            <Spec k="Profit cap" v={`${params.profitCapMultiple.value}× margin after fee`} />
            <Spec k="New risk allowed while" v="reserved ≤ 80% of free" />
            <Spec k="Liquidations" v="at the index, 50 bps to house" />
            <Spec k="Withdrawals" v="reviewed, paid on chain" />
          </SpecSheet>
          <p className="muted-sm" style={{ marginTop: 14 }}>Check the numbers yourself on <Link className="xlink" href="/proof">Proof</Link>: the company wallet&apos;s USDG balance is read live from Robinhood Chain.</p>
        </Section>
      </div>
    </>
  );
}
