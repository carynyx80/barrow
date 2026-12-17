"use client";
import { useQuery } from "@tanstack/react-query";
import { denylist, feeds, robinhoodChain, tokens, uniswapV4 } from "@squawk/config";
import { api, type ProofData } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtInt, fmtPrice, short } from "@/lib/format";
import { Offline, PageHead, Section, Skel } from "./ui";

const Addr = ({ a }: { a: string | null }) => a ? <a className="addr" href={explorerAddr(a)} target="_blank" rel="noopener noreferrer" title={a}>{short(a, 10, 8)}</a> : <span className="muted">—</span>;
const Ok = ({ ok, live }: { ok: boolean | null; live: boolean }) =>
  !live ? <span className="okmark m">[ not checked ]</span> : ok ? <span className="okmark y">[ OK ]</span> : <span className="okmark n">[ FAIL ]</span>;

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

  return (
    <>
      <PageHead kicker="Verification" title="Proof" sub="Every address the app knows, checked against the live chain. Nothing here is typed in by hand at runtime: the API reads it from Robinhood Chain and this page shows exactly what came back." />
      <div className="proof-meta">
        <span className="chip"><i />chain {d?.chainId ?? robinhoodChain.id}</span>
        {d?.block != null && <span className="chip"><i />block {fmtInt(d.block)}</span>}
        {d?.checkedAt != null && <span className="chip"><i />checked {fmtAgo(d.checkedAt)}</span>}
        {!live && !rowsLoading && <span className="chip" style={{ color: "var(--bad)" }}>live check unavailable</span>}
      </div>
      {q.isError && <div style={{ margin: "16px 0" }}><Offline what="API offline">The live check could not run. The tables below list the configured entries with their verification ids and dates, marked as not checked.</Offline></div>}

      <Section title="Tokens">
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Symbol</th><th>Address</th><th className="r">Decimals</th><th className="r">Code</th><th>V</th><th>Status</th></tr></thead>
          <tbody>{rowsLoading ? skel(6) : tokRows.map((t) => (
            <tr key={t.address}>
              <td><b style={{ color: "var(--text)" }}>{t.symbol}</b>{!t.enabled && <span className="muted"> · off</span>}</td>
              <td><Addr a={t.address} /></td>
              <td className="r mono">{t.decimals ?? "—"} / {t.expectedDecimals}</td>
              <td className="r mono">{t.codeSize != null ? `${fmtInt(t.codeSize)} B` : "—"}</td>
              <td className="mono">{t.vId}</td>
              <td><Ok ok={t.ok} live={live} /></td>
            </tr>))}</tbody>
        </table></div>
      </Section>

      <Section title="Price feeds" aside={<span>Chainlink proxies, 8 decimals</span>}>
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Feed</th><th>Address</th><th className="r">Answer</th><th className="r">Updated</th><th>Status</th></tr></thead>
          <tbody>{rowsLoading ? skel(6) : feedRows.map((f) => (
            <tr key={f.address}>
              <td><b style={{ color: "var(--text)" }}>{f.id}</b><br /><span className="muted-sm">{f.description ?? ""}</span></td>
              <td><Addr a={f.address} /></td>
              <td className="r mono">{f.answer ? fmtPrice(f.answer, { max: 4 }) : "—"}</td>
              <td className="r mono">{f.updatedAt ? fmtAgo(f.updatedAt) : "—"}</td>
              <td><Ok ok={f.ok} live={live} /></td>
            </tr>))}</tbody>
        </table></div>
      </Section>

      <div className="g2" style={{ alignItems: "start" }}>
        <Section title="Pool contracts" aside={<span>Uniswap v4 deployment</span>}>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Contract</th><th>Address</th><th className="r">Code</th><th>Status</th></tr></thead>
            <tbody>{rowsLoading ? skel(4) : uniRows.map((u) => (
              <tr key={u.address}><td>{u.name}</td><td><Addr a={u.address} /></td><td className="r mono">{u.codeSize != null ? fmtInt(u.codeSize) : "—"}</td><td><Ok ok={u.ok} live={live} /></td></tr>))}</tbody>
          </table></div>
        </Section>
        <Section title="Squawk contracts">
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Contract</th><th>Address</th><th>Status</th></tr></thead>
            <tbody>{rowsLoading ? skel(4) : conRows.map((c) => (
              <tr key={c.name}><td>{c.name}</td><td><Addr a={c.address} /></td><td><span className="okmark w">[ {c.status.toUpperCase()} ]</span></td></tr>))}</tbody>
          </table></div>
        </Section>
      </div>

      <Section title="Deny list" aside={<span>Constant. Governance cannot add these.</span>}>
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Address</th><th>What</th><th>Why denied</th><th className="r">Code</th></tr></thead>
          <tbody>{rowsLoading ? skel(4) : denyRows.map((x) => (
            <tr key={x.address}><td><Addr a={x.address} /></td><td>{x.what}</td><td className="muted">{x.why}</td><td className="r mono">{x.codeSize != null ? fmtInt(x.codeSize) : "—"}</td></tr>))}</tbody>
        </table></div>
      </Section>
    </>
  );
}
