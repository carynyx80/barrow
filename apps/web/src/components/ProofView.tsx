"use client";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { denylist, feeds, robinhoodChain, tokens, uniswapV4 } from "@squawk/config";
import { api, type ProofData } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { fmtAgo, fmtInt, fmtPrice, short } from "@/lib/format";
import { deploySim } from "@/lib/evidence";
import { Lbl } from "./hw";
import { Offline, PageHead, Skel } from "./ui";

const Addr = ({ a }: { a: string | null }) => a ? <a className="addr" href={explorerAddr(a)} target="_blank" rel="noopener noreferrer" title={a}>{short(a, 8, 6)}</a> : <span className="t-muted">—</span>;

type St = "ok" | "fail" | "idle";
const st = (ok: boolean | null, live: boolean): St => (!live ? "idle" : ok ? "ok" : "fail");
const ST_TXT: Record<St, string> = { ok: "OK", fail: "FAIL", idle: "NOT CHECKED" };

function Row({ s, name, addr, value, v }: { s: St; name: ReactNode; addr: string | null; value: ReactNode; v?: string }) {
  return (
    <li className={`cr cr-${s}`}>
      <i className="cr-led" aria-hidden="true" />
      <span className="cr-name">{name}</span>
      <span className="cr-addr mono"><Addr a={addr} /></span>
      <span className="cr-val mono">{value}</span>
      <span className="cr-v mono">{v ?? ""}</span>
      <span className="cr-st mono">{ST_TXT[s]}</span>
    </li>
  );
}

function Bay({ n, title, aside, onReread, busy, children, head }: { n: string; title: string; aside?: ReactNode; onReread?: () => void; busy?: boolean; children: ReactNode; head?: [string, string, string] }) {
  return (
    <section className="bay" aria-labelledby={`bay-${n}`}>
      <div className="sect-h">
        <h2 id={`bay-${n}`}><span className="sect-n mono">{n}</span>{title}</h2>
        <span className="bay-r">
          {aside && <span className="sect-aside mono">{aside}</span>}
          {onReread && <button className="key key-ghost key-sm bay-rr" onClick={onReread} disabled={busy} aria-label={`Re-read ${title.toLowerCase()} from the chain`}><i className={busy ? "spin" : ""} aria-hidden="true" />{busy ? "Reading" : "Re-read"}</button>}
        </span>
      </div>
      {head && <div className="cr-head mono" aria-hidden="true"><span /><span>Name</span><span>Address</span><span>{head[0]}</span><span>{head[1]}</span><span>{head[2]}</span></div>}
      {children}
    </section>
  );
}

const uniNames: Record<string, string> = { poolManager: "PoolManager", positionManager: "PositionManager", v4Quoter: "V4Quoter", stateView: "StateView", permit2: "Permit2", positionDescriptor: "PositionDescriptor" };
const squawkContracts = ["SquawkRegistry", "SquawkAccountFactory", "SquawkRouter", "SquawkHook", "SquawkCalls", "SquawkFeeRouter", "SquawkPerps", "SquawkVault", "SquawkOracle", "SquawkSessionManager"];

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
  const conRows = d?.contracts ?? squawkContracts.map((n) => ({ name: n, address: null, status: "not-deployed" }));
  const skel = (n: number) => Array.from({ length: n }, (_, i) => <li key={i} className="cr cr-idle"><i className="cr-led" /><Skel w="100%" h={12} /></li>);
  const okN = (rows: { ok: boolean }[]) => rows.filter((r) => r.ok).length;
  const deployed = conRows.filter((c) => c.status !== "not-deployed").length;

  const meters: [string, number | null, number][] = [
    ["Tokens", live ? okN(tokRows) : null, tokRows.length],
    ["Feeds", live ? okN(feedRows) : null, feedRows.length],
    ["Pool contracts", live ? okN(uniRows) : null, uniRows.length],
    ["Squawk deployed", deployed, conRows.length],
  ];

  return (
    <>
      <PageHead ch="09" kicker="Verification console" title="Proof" sub="Every address the app knows, checked against the live chain. Nothing here is typed in by hand at runtime: the API reads it from Robinhood Chain and this page shows exactly what came back." />
      <div className="proof-console">
        <div className="pc-strip mono">
          <span><Lbl>Chain</Lbl>{d?.chainId ?? robinhoodChain.id}</span>
          <span><Lbl>Block</Lbl>{d?.block != null ? fmtInt(d.block) : "—"}</span>
          <span><Lbl>Checked</Lbl>{d?.checkedAt != null ? fmtAgo(d.checkedAt) : loading ? "running…" : "live check unavailable"}</span>
          <button className="key key-pink key-sm" onClick={reread} disabled={busy}>{busy ? "Reading chain…" : "Re-read all"}</button>
        </div>
        <div className="pc-meters">
          {meters.map(([k, ok, n]) => (
            <div key={k} className="pcm">
              <Lbl>{k}</Lbl>
              <b className="mono">{ok ?? "—"}<small>/{n}</small></b>
              <span className="pcm-segs" role="img" aria-label={ok === null ? `${k}: not checked` : `${k}: ${ok} of ${n}`}>
                {Array.from({ length: n }, (_, i) => <i key={i} className={ok === null ? "" : i < ok ? (k === "Squawk deployed" ? "w" : "y") : k === "Squawk deployed" ? "z" : "n"} />)}
              </span>
            </div>
          ))}
          <div className="pcm pcm-deny"><Lbl>Quarantined</Lbl><b className="mono">{denyRows.length}</b><span className="mono pcm-note">deny list, constant</span></div>
        </div>
      </div>
      {q.isError && <div className="pg-row" style={{ paddingTop: 16 }}><Offline what="API offline">The live check could not run. The rows below list the configured entries with their verification ids, marked as not checked.</Offline></div>}

      <Bay n="01" title="Tokens" aside="ERC-20 · matched by address" onReread={reread} busy={busy} head={["Decimals · code", "V", "Status"]}>
        <ul className="crl">{loading ? skel(6) : tokRows.map((t) => (
          <Row key={t.address} s={st(t.ok, live)} v={t.vId}
            name={<><b>{t.symbol}</b>{!t.enabled && <span className="t-muted"> · off</span>}</>} addr={t.address}
            value={<>{t.decimals ?? "—"}/{t.expectedDecimals} dec · {t.codeSize != null ? `${fmtInt(t.codeSize)} B` : "—"}</>} />
        ))}</ul>
      </Bay>

      <Bay n="02" title="Price feeds" aside="Chainlink proxies, 8 decimals" onReread={reread} busy={busy} head={["Answer · updated", "V", "Status"]}>
        <ul className="crl">{loading ? skel(6) : feedRows.map((f) => (
          <Row key={f.address} s={st(f.ok, live)} v={feeds.find((x) => x.id === f.id)?.vId}
            name={<><b>{f.id}</b></>} addr={f.address}
            value={<>{f.answer ? fmtPrice(f.answer, { max: 4 }) : "—"} · {f.updatedAt ? fmtAgo(f.updatedAt) : "—"}</>} />
        ))}</ul>
      </Bay>

      <Bay n="03" title="Pool contracts" aside="Uniswap v4 · code at address" onReread={reread} busy={busy} head={["Code size", "V", "Status"]}>
        <ul className="crl">{loading ? skel(4) : uniRows.map((u) => (
          <Row key={u.address} s={st(u.ok, live)} v="V6" name={u.name} addr={u.address} value={u.codeSize != null ? `${fmtInt(u.codeSize)} B` : "—"} />
        ))}</ul>
      </Bay>

      <section className="bay" aria-labelledby="bay-04">
        <div className="sect-h"><h2 id="bay-04"><span className="sect-n mono">04</span>Squawk contracts</h2><span className="sect-aside mono">{deployed}/{conRows.length} deployed</span></div>
        <div className="slots">
          {conRows.map((c) => (
            <div key={c.name} className={`slot ${c.status === "not-deployed" ? "empty" : ""}`}>
              <span className="mono slot-k">{c.status === "not-deployed" ? "EMPTY SLOT" : "LIVE"}</span>
              <b>{c.name}</b>
              <span className="mono slot-v">{c.address ? <Addr a={c.address} /> : c.status.replace("-", " ").toUpperCase()}</span>
            </div>
          ))}
        </div>
        <div className="sim">
          <span className="eqtag eqtag-warn">SIMULATED</span>
          <p>A deploy dry run on a local fork, {deploySim.date}: {deploySim.transactions} transactions ({deploySim.creates} contract creations), {fmtInt(deploySim.gas)} gas, about {deploySim.estEth} ETH. Nothing was broadcast. The dry run&apos;s addresses came from a throwaway key, so they are deliberately not shown.</p>
          <span className="mono t-muted">{deploySim.source}</span>
        </div>
      </section>

      <section className="bay" aria-labelledby="bay-05">
        <div className="sect-h"><h2 id="bay-05"><span className="sect-n mono">05</span>Quarantine</h2><span className="sect-aside mono">Deny list · constant · governance cannot add these</span></div>
        <ul className="quar">{loading ? skel(4) : denyRows.map((x) => (
          <li key={x.address}>
            <span className="quar-tag mono">DENIED</span>
            <span className="quar-a mono"><Addr a={x.address} /></span>
            <span className="quar-w"><b>{x.what}</b><small>{x.why}</small></span>
            <span className="mono t-muted quar-c">{x.codeSize != null ? `${fmtInt(x.codeSize)} B code` : "code —"}</span>
          </li>
        ))}</ul>
      </section>
    </>
  );
}
