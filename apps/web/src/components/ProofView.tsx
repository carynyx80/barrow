"use client";
import { useQuery } from "@tanstack/react-query";
import { denylist, feeds, robinhoodChain, tokens, uniswapV4 } from "@squawk/config";
import { api, type ProofData } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtInt, fmtPrice, short } from "@/lib/format";
import { Lbl } from "./hw";
import { Offline, PageHead, Section, Skel } from "./ui";

const Addr = ({ a }: { a: string | null }) => a ? <a className="addr" href={explorerAddr(a)} target="_blank" rel="noopener noreferrer" title={a}>{short(a, 10, 8)}</a> : <span className="t-muted">—</span>;
const Ok = ({ ok, live }: { ok: boolean | null; live: boolean }) =>
  !live ? <span className="okmark m">[ NOT CHECKED ]</span> : ok ? <span className="okmark y">[ OK ]</span> : <span className="okmark n">[ FAIL ]</span>;

const uniNames: Record<string, string> = { poolManager: "PoolManager", positionManager: "PositionManager", v4Quoter: "V4Quoter", stateView: "StateView", permit2: "Permit2", positionDescriptor: "PositionDescriptor" };
const squawkContracts = ["SquawkRegistry", "SquawkAccountFactory", "SquawkRouter", "SquawkHook", "SquawkCalls", "SquawkFeeRouter", "SquawkPerps", "SquawkVault", "SquawkOracle", "SquawkSessionManager"];

export function ProofView() {
  const q = useQuery({ queryKey: ["proof"], queryFn: () => api<ProofData>("/v1/proof", { timeoutMs: 20_000 }), refetchInterval: 300_000, retry: 1 });
  const d = q.data;
  const live = !!d;
  const rowsLoading = q.isLoading;

  const tokRows = d?.tokens ?? tokens.map((t) => ({ symbol: t.symbol, address: t.address, expectedDecimals: t.decimals, decimals: null, totalSupply: null, codeSize: null, ok: false, vId: t.vId, enabled: t.enabled }));
  const feedRows = d?.feeds ?? feeds.map((f) => ({ id: f.id, address: f.address, description: f.description, decimals: null, answer: null, updatedAt: null, ok: false }));
  const uniRows = d?.uniswap ?? Object.entries(uniswapV4).map(([k, a]) => ({ name: uniNames[k] ?? k, address: a, codeSize: null, ok: false }));
  const denyRows = d?.denylist ?? denylist.map((x) => ({ ...x, codeSize: null }));
  const conRows = d?.contracts ?? squawkContracts.map((n) => ({ name: n, address: null, status: "not-deployed" }));
  const skel = (n: number) => Array.from({ length: n }, (_, i) => <tr key={i}><td colSpan={6}><Skel w="100%" h={12} /></td></tr>);
  const count = (rows: { ok: boolean }[]) => live ? `${rows.filter((r) => r.ok).length}` : "—";
  const deployed = conRows.filter((c) => c.status !== "not-deployed").length;

  return (
    <>
      <PageHead ch="09" kicker="Verification" title="Proof" sub="Every address the app knows, checked against the live chain. Nothing here is typed in by hand at runtime: the API reads it from Robinhood Chain and this page shows exactly what came back." />
      <div className="proof-meta mono">
        <span><Lbl>Chain</Lbl>{d?.chainId ?? robinhoodChain.id}</span>
        <span><Lbl>Block</Lbl>{d?.block != null ? fmtInt(d.block) : "—"}</span>
        <span><Lbl>Checked</Lbl>{d?.checkedAt != null ? fmtAgo(d.checkedAt) : rowsLoading ? "running…" : "live check unavailable"}</span>
      </div>
      <div className="proof-sum">
        <div><Lbl>Tokens ok</Lbl><b>{count(tokRows)}<small>/{tokRows.length}</small></b></div>
        <div><Lbl>Feeds ok</Lbl><b>{count(feedRows)}<small>/{feedRows.length}</small></b></div>
        <div><Lbl>Pool contracts ok</Lbl><b>{count(uniRows)}<small>/{uniRows.length}</small></b></div>
        <div><Lbl>Squawk deployed</Lbl><b>{deployed}<small>/{conRows.length}</small></b></div>
        <div><Lbl>Denied</Lbl><b>{denyRows.length}</b></div>
      </div>
      {q.isError && <div className="pg-row" style={{ paddingTop: 16 }}><Offline what="API offline">The live check could not run. The tables below list the configured entries with their verification ids and dates, marked as not checked.</Offline></div>}

      <Section n="01" title="Tokens">
        <div className="tbl-wrap" tabIndex={0}><table className="tbl">
          <thead><tr><th>Symbol</th><th>Address</th><th className="r">Decimals</th><th className="r">Code</th><th>V</th><th>Status</th></tr></thead>
          <tbody>{rowsLoading ? skel(6) : tokRows.map((t) => (
            <tr key={t.address}>
              <td><b>{t.symbol}</b>{!t.enabled && <span className="t-muted"> · off</span>}</td>
              <td><Addr a={t.address} /></td>
              <td className="r mono">{t.decimals ?? "—"} / {t.expectedDecimals}</td>
              <td className="r mono">{t.codeSize != null ? `${fmtInt(t.codeSize)} B` : "—"}</td>
              <td className="mono">{t.vId}</td>
              <td><Ok ok={t.ok} live={live} /></td>
            </tr>))}</tbody>
        </table></div>
      </Section>

      <Section n="02" title="Price feeds" aside={<span className="mono">Chainlink proxies, 8 decimals</span>}>
        <div className="tbl-wrap" tabIndex={0}><table className="tbl">
          <thead><tr><th>Feed</th><th>Address</th><th className="r">Answer</th><th className="r">Updated</th><th>Status</th></tr></thead>
          <tbody>{rowsLoading ? skel(6) : feedRows.map((f) => (
            <tr key={f.address}>
              <td><b>{f.id}</b> <span className="t-muted">{f.description ?? ""}</span></td>
              <td><Addr a={f.address} /></td>
              <td className="r mono">{f.answer ? fmtPrice(f.answer, { max: 4 }) : "—"}</td>
              <td className="r mono">{f.updatedAt ? fmtAgo(f.updatedAt) : "—"}</td>
              <td><Ok ok={f.ok} live={live} /></td>
            </tr>))}</tbody>
        </table></div>
      </Section>

      <div className="pg-g">
        <Section n="03" title="Pool contracts" aside={<span className="mono">Uniswap v4</span>}>
          <div className="tbl-wrap" tabIndex={0}><table className="tbl">
            <thead><tr><th>Contract</th><th>Address</th><th className="r">Code</th><th>Status</th></tr></thead>
            <tbody>{rowsLoading ? skel(4) : uniRows.map((u) => (
              <tr key={u.address}><td>{u.name}</td><td><Addr a={u.address} /></td><td className="r mono">{u.codeSize != null ? fmtInt(u.codeSize) : "—"}</td><td><Ok ok={u.ok} live={live} /></td></tr>))}</tbody>
          </table></div>
        </Section>
        <Section n="04" title="Squawk contracts">
          <div className="tbl-wrap" tabIndex={0}><table className="tbl">
            <thead><tr><th>Contract</th><th>Address</th><th>Status</th></tr></thead>
            <tbody>{rowsLoading ? skel(4) : conRows.map((c) => (
              <tr key={c.name}><td>{c.name}</td><td><Addr a={c.address} /></td><td><span className="okmark w">[ {c.status.toUpperCase()} ]</span></td></tr>))}</tbody>
          </table></div>
        </Section>
      </div>

      <Section n="05" title="Deny list" aside={<span className="mono">Constant. Governance cannot add these.</span>}>
        <div className="tbl-wrap" tabIndex={0}><table className="tbl">
          <thead><tr><th>Address</th><th>What</th><th>Why denied</th><th className="r">Code</th></tr></thead>
          <tbody>{rowsLoading ? skel(4) : denyRows.map((x) => (
            <tr key={x.address}><td><Addr a={x.address} /></td><td>{x.what}</td><td className="t-muted">{x.why}</td><td className="r mono">{x.codeSize != null ? fmtInt(x.codeSize) : "—"}</td></tr>))}</tbody>
        </table></div>
      </Section>
    </>
  );
}
