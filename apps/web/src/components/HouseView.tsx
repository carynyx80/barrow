"use client";
import Link from "next/link";
import { params } from "@squawk/config";
import { isCompany, usdg, useAdminOverview, useCompanyWallet, useReserves } from "@/lib/account";
import { useSignedIn } from "@/lib/auth";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtInt, short } from "@/lib/format";
import { Spec, SpecSheet } from "./hw";
import { Custodial, Offline, PageHead, Section, Skel } from "./ui";

const num = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

/** A horizontal measure against a limit line. With no value nothing is drawn. */
function Measure({ label, value, max, limit, readout, note }: { label: string; value: number | null; max: number; limit?: number; readout: string; note: string }) {
  const w = value === null ? 0 : Math.max(0, Math.min(1, value / max)) * 100;
  return (
    <figure className="measure" aria-label={`${label}: ${value === null ? "no reading" : readout}`}>
      <figcaption><span className="lbl">{label}</span><b className="measure-v">{readout}</b></figcaption>
      <span className="measure-track" aria-hidden="true">
        <i style={{ width: `${w}%` }} />
        {limit !== undefined && <span className="measure-lim" style={{ left: `${(limit / max) * 100}%` }} />}
      </span>
      <span className="cap">{note}</span>
    </figure>
  );
}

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
  const oi = ov.data?.openInterest ?? [];
  const oiMax = (id: string) => { const o = oi.find((x) => x.marketId === id); return Math.max(Number(o?.long ?? 0), Number(o?.short ?? 0)) || 1; };
  const fig = (k: string, v: number | null, sub: string) => (
    <div className="ledger-fig">
      <dt>{k}</dt>
      <dd>{r.isLoading ? <Skel w={120} h={30} /> : v === null ? "—" : usdg(v, 0)}<span className="cap dd-sub">{sub}</span></dd>
    </div>
  );
  return (
    <div className="wrap">
      <PageHead ch="07" kicker="Counterparty" title="House book" sub="Barrow's house takes the other side of every trade. Reserves are the live USDG balance of the company wallet; liabilities are every user balance plus what is owed on open positions. New risk is refused when reserved profit would not fit."
        right={<Custodial />} meta={d?.checkedAt ? <span className="t-muted">Read {fmtAgo(d.checkedAt)}{d.block ? ` · block ${fmtInt(d.block)}` : ""}</span> : null} />
      {r.isError && <Offline what="Reserves offline">The house book is read from the chain and the ledger by the Barrow API, which is unreachable. Nothing is shown rather than a guess.</Offline>}
      <section className="balblock house-block" aria-labelledby="hb-h">
        <div className="bal-main">
          <h2 id="hb-h" className="bal-k">Coverage</h2>
          <p className="bal-v"><span className="bignum">{r.isLoading ? "…" : cover === null ? (liab === 0 && reserves !== null ? "No debt" : "—") : `${cover.toFixed(2)}×`}</span></p>
          <p className="bal-sub">reserves ÷ liabilities · USDG in the company wallet against everything owed</p>
        </div>
        <dl className="bal-figs">
          <div className="bal-fig"><dt>Reserves</dt><dd>{reserves === null ? "—" : usdg(reserves, 0)}<span className="bal-sub dd-sub">USDG · company wallet balanceOf</span></dd></div>
          <div className="bal-fig"><dt>Liabilities</dt><dd>{liab === null ? "—" : usdg(liab, 0)}<span className="bal-sub dd-sub">USDG · balances + held + owed</span></dd></div>
        </dl>
      </section>
      <div className="cols cols-6-6">
        <Section n="1" title="Free and reserved" id="ledger-h">
          <dl className="ledger-figs">
            {fig("Free reserves", free, "USDG · reserves − liabilities")}
            {fig("Reserved profit", reserved, `USDG · ${params.profitCapMultiple.value}× margin per position`)}
          </dl>
        </Section>
        <Section n="2" title="Limits" id="lim-h">
          <Measure label="Reserved profit as share of free + reserved" value={util} max={100} limit={80} readout={util === null ? "—" : `${util}%`} note="New risk is refused past the 80% line." />
          <Measure label="Coverage" value={cover} max={Math.max(2, cover ?? 0)} limit={1} readout={cover === null ? "—" : `${cover.toFixed(2)}×`} note="The line marks 1×: reserves equal to liabilities." />
        </Section>
      </div>
      <div className="cols cols-7-5">
        <Section n="3" title="Open interest by market" id="oi-h" aside={<span>{admin ? "base units · short vs long" : "published to the desk admin"}</span>}>
          {!admin ? (
            <p className="body-s">Per-market open interest is computed by the engine and shown on the <Link className="xlink" href="/admin">desk admin</Link> page. The totals above are public.</p>
          ) : ov.isLoading ? <Skel w="100%" h={60} /> : oi.length === 0 ? (
            <p className="body-s">No open interest on any market.</p>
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
        <Section n="4" title="How the house stays good" id="good-h">
          <SpecSheet>
            <Spec k="Custody" v="Barrow company wallet" />
            <Spec k="Wallet" v={<a className="xlink mono" href={explorerAddr(wallet)} target="_blank" rel="noopener noreferrer">{short(wallet)}</a>} />
            <Spec k="Profit cap" v={`${params.profitCapMultiple.value}× margin after fee`} />
            <Spec k="New risk allowed while" v="reserved ≤ 80% of free" />
            <Spec k="Liquidations" v="at the index, 50 bps to house" />
            <Spec k="Withdrawals" v="automatic within limits, else reviewed" />
          </SpecSheet>
          <p className="body-s">Check the numbers yourself on <Link className="xlink" href="/proof">Proof</Link>: the company wallet&apos;s USDG balance is read live from Robinhood Chain.</p>
        </Section>
      </div>
    </div>
  );
}
