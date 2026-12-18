"use client";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { companyWallet, denylist, feeds, robinhoodChain, tokens, uniswapV4 } from "@squawk/config";
import { api, type ProofData } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtInt, fmtPrice, short } from "@/lib/format";
import { usdg, useReserves } from "@/lib/account";
import { Offline, PageHead, Section, Skel } from "./ui";

const Addr = ({ a }: { a: string | null }) => a ? <a className="addr" href={explorerAddr(a)} target="_blank" rel="noopener noreferrer" title={a}>{short(a, 8, 6)}</a> : <span className="t-muted">none</span>;

type St = "ok" | "fail" | "idle";
const st = (ok: boolean | null, live: boolean): St => (!live ? "idle" : ok ? "ok" : "fail");
const ST_TXT: Record<St, string> = { ok: "✓ OK", fail: "✕ Fail", idle: "Not checked" };

function Rows({ head, loading, n, children }: { head: [string, string]; loading: boolean; n: number; children: ReactNode }) {
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl chk-t">
        <thead><tr><th scope="col">Name</th><th scope="col">Address</th><th scope="col">{head[0]}</th><th scope="col">{head[1]}</th><th scope="col" className="r">Status</th></tr></thead>
        <tbody>{loading ? Array.from({ length: n }, (_, i) => <tr key={i}><td colSpan={5}><Skel w="100%" h={12} /></td></tr>) : children}</tbody>
      </table>
    </div>
  );
}
function Row({ s, name, addr, value, v }: { s: St; name: ReactNode; addr: string | null; value: ReactNode; v?: string }) {
  return (
    <tr>
      <td>{name}</td>
      <td className="mono"><Addr a={addr} /></td>
      <td className="mono">{value}</td>
      <td className="mono t-muted">{v ?? ""}</td>
      <td className={`r chk chk-${s}`}>{ST_TXT[s]}</td>
    </tr>
  );
}

const uniNames: Record<string, string> = { poolManager: "PoolManager", positionManager: "PositionManager", v4Quoter: "V4Quoter", stateView: "StateView", permit2: "Permit2", positionDescriptor: "PositionDescriptor" };

/** Proof of reserves: the company wallet's live USDG balance set against everything Barrow owes. */
function Reserves() {
  const r = useReserves();
  const d = r.data;
  const wallet = d?.companyWallet ?? companyWallet;
  const res = d?.reservesUsdg != null ? Number(d.reservesUsdg) : null;
  const liab = d ? Number(d.liabilities) : null;
  const cover = res !== null && liab !== null && liab > 0 ? res / liab : null;
  const top = Math.max(res ?? 0, liab ?? 0, 1);
  const ok = res !== null && liab !== null ? res >= liab : null;
  return (
    <section className="por" aria-labelledby="por-h">
      <div className="por-verdict">
        <h2 id="por-h" className="bal-k">Proof of reserves</h2>
        {r.isError ? <p className="bal-msg">The API could not be reached, so no reserve figure is shown.</p> : (
          <div className="por-v">
            <span className="por-big">{r.isLoading ? "…" : cover === null ? (liab === 0 && res !== null ? "No debt" : "No read") : `${cover.toFixed(cover >= 10 ? 0 : 2)}×`}</span>
            <span className="por-say">{ok === null ? "coverage" : ok ? "reserves cover liabilities" : "reserves below liabilities"} · free {d ? usdg(d.freeReserves) : "…"} · reserved profit {d ? usdg(d.reservedProfit) : "…"}</span>
          </div>
        )}
        <p className="bal-sub">{d?.checkedAt ? `Read ${fmtAgo(d.checkedAt)}` : r.isLoading ? "Reading…" : "Live check unavailable"}{d?.block ? ` · block ${fmtInt(d.block)}` : ""}</p>
        <button className="btn btn-onbrand-ghost btn-sm" onClick={() => void r.refetch()} disabled={r.isFetching}>{r.isFetching ? "Reading…" : "Re-read reserves"}</button>
      </div>
      <div className="por-detail">
        <span className="lbl">Company wallet · holds all deposits</span>
        <a className="por-addr mono" href={`https://robinhoodchain.blockscout.com/address/${wallet}`} target="_blank" rel="noopener noreferrer">{wallet}<span className="sr-only"> on Blockscout (opens in a new tab)</span></a>
        <p className="body-s">Reserves are USDG <span className="mono">balanceOf</span> this address, read live from Robinhood Chain. Open it on the explorer and check the number yourself.</p>
        {!r.isError && (
          <div className="por-bars" role="img" aria-label={res === null || liab === null ? "Reserves not read yet" : `Reserves ${usdg(res)} USDG, liabilities ${usdg(liab)} USDG`}>
            <div className="por-row"><span className="lbl">Reserves</span><span className="por-track"><i className="por-res" style={{ width: `${((res ?? 0) / top) * 100}%` }} /></span><b className="mono">{r.isLoading ? <Skel w={90} /> : res === null ? "No read" : usdg(res)}</b></div>
            <div className="por-row"><span className="lbl">Liabilities</span><span className="por-track"><i className="por-liab" style={{ width: `${((liab ?? 0) / top) * 100}%` }} /></span><b className="mono">{r.isLoading ? <Skel w={90} /> : liab === null ? "No read" : usdg(liab)}</b></div>
          </div>
        )}
      </div>
    </section>
  );
}

export function ProofView() {
  const q = useQuery({ queryKey: ["proof"], queryFn: () => api<ProofData>("/v1/proof", { timeoutMs: 20_000 }), refetchInterval: 300_000, retry: 1 });
  const d = q.data;
  const live = !!d;
  const loading = q.isLoading;
  const busy = q.isFetching;
  const reread = () => void q.refetch();

  const tokRows = d?.tokens ?? tokens.map((t) => ({ symbol: t.symbol, address: t.address, expectedDecimals: t.decimals, decimals: null, totalSupply: null, codeSize: null, ok: false, vId: t.vId, enabled: t.enabled }));
  const feedRows = d?.feeds ?? feeds.map((f) => ({ id: f.id, address: f.address, description: f.description, decimals: null, answer: null, updatedAt: null, ok: false }));
  const uniRows = d?.uniswap ?? Object.entries(uniswapV4).map(([k, a]) => ({ name: uniNames[k] ?? k, address: a, codeSize: null, ok: false }));
  const denyRows = d?.denylist ?? denylist.map((x) => ({ ...x, codeSize: null }));
  const okN = (rows: { ok: boolean }[]) => rows.filter((r) => r.ok).length;
  const tally: [string, number | null, number][] = [
    ["Tokens", live ? okN(tokRows) : null, tokRows.length],
    ["Price feeds", live ? okN(feedRows) : null, feedRows.length],
    ["Pool contracts", live ? okN(uniRows) : null, uniRows.length],
  ];

  return (
    <div className="wrap">
      <PageHead ch="09" kicker="Verification" title="Proof" sub="Reserves first: the company wallet's live USDG balance against what Barrow owes. Then every address the app knows, checked against the live chain. Every number is read live from Robinhood Chain, exactly as it came back." />
      <Reserves />
      <div className="chkbar">
        <dl className="figs">
          <div><dt>Chain</dt><dd>{d?.chainId ?? robinhoodChain.id}</dd></div>
          <div><dt>Block</dt><dd>{d?.block != null ? fmtInt(d.block) : "…"}</dd></div>
          {tally.map(([k, ok, n]) => <div key={k}><dt>{k} verified</dt><dd>{ok ?? "…"}<small> of {n}</small></dd></div>)}
          <div><dt>Quarantined</dt><dd>{denyRows.length}</dd></div>
        </dl>
        <p className="chkbar-r"><span className="t-muted">{d?.checkedAt != null ? `Checked ${fmtAgo(d.checkedAt)}` : loading ? "Running…" : "Live check unavailable"}</span><button className="btn btn-primary btn-sm" onClick={reread} disabled={busy}>{busy ? "Reading chain…" : "Re-read all"}</button></p>
      </div>
      {q.isError && <Offline what="Live check unavailable">The live check could not run. The rows below list every address with its verification id, marked as not checked.</Offline>}

      <Section n="1" title="Tokens" id="tok-h" aside={<span>ERC-20 · matched by address</span>}>
        <Rows head={["Decimals · code", "Check"]} loading={loading} n={6}>{tokRows.map((t) => (
          <Row key={t.address} s={st(t.ok, live)} v={t.vId} name={<><b>{t.symbol}</b>{!t.enabled && <span className="t-muted"> · off</span>}</>} addr={t.address}
            value={<>{t.decimals ?? "?"}/{t.expectedDecimals} dec · {t.codeSize != null ? `${fmtInt(t.codeSize)} B` : "no code read"}</>} />
        ))}</Rows>
      </Section>

      <Section n="2" title="Price feeds" id="feed-h" aside={<span>Chainlink proxies, 8 decimals</span>}>
        <Rows head={["Answer · updated", "Check"]} loading={loading} n={6}>{feedRows.map((f) => (
          <Row key={f.address} s={st(f.ok, live)} v={feeds.find((x) => x.id === f.id)?.vId} name={<b>{f.id}</b>} addr={f.address}
            value={<>{f.answer ? fmtPrice(f.answer, { max: 4 }) : "no answer"} · {f.updatedAt ? fmtAgo(f.updatedAt) : "never"}</>} />
        ))}</Rows>
      </Section>

      <Section n="3" title="Pool contracts" id="uni-h" aside={<span>Uniswap v4 · code at address</span>}>
        <Rows head={["Code size", "Check"]} loading={loading} n={4}>{uniRows.map((u) => (
          <Row key={u.address} s={st(u.ok, live)} v="V6" name={u.name} addr={u.address} value={u.codeSize != null ? `${fmtInt(u.codeSize)} B` : "no code read"} />
        ))}</Rows>
      </Section>

      <Section n="4" title="Quarantine" id="deny-h" aside={<span>Deny list · constant · never credited as deposits</span>}>
        <div className="tbl-wrap" tabIndex={0}>
          <table className="tbl">
            <thead><tr><th scope="col">Address</th><th scope="col">What it is</th><th scope="col">Why it is denied</th><th scope="col" className="r">Code</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={4}><Skel w="100%" h={12} /></td></tr> : denyRows.map((x) => (
                <tr key={x.address}>
                  <td className="mono"><Addr a={x.address} /></td>
                  <td><b>{x.what}</b></td>
                  <td className="t-muted">{x.why}</td>
                  <td className="r mono t-muted">{x.codeSize != null ? `${fmtInt(x.codeSize)} B` : "no code read"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
