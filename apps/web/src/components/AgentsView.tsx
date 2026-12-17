"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { markets, params } from "@squawk/config";
import { api, del, post, type ApiKey } from "@/lib/api";
import { useSignedIn } from "@/lib/auth";
import { runtime } from "@/lib/runtime";
import { fmtAgo, toMs } from "@/lib/format";
import { Lbl, Spec, SpecSheet } from "./hw";
import { CopyKey } from "./QR";
import { SignInKey } from "./SignInKey";
import { Custodial, Offline, PageHead, Section, Skel } from "./ui";

const READ_TOOLS: [string, string][] = [["list_markets", "markets and states"], ["get_market", "one market, index, feed age"], ["get_quote", "ticket math, no order"], ["get_account", "balance, held, equity"], ["get_positions", "open positions"], ["list_open_calls", "calls in their window"]];
const WRITE_TOOLS: [string, string][] = [["place_order", "open a position"], ["close_position", "flatten or cut size"], ["copy_call", "copy within 3:00"], ["fade_call", "fade within 3:00"]];

function ToolRack({ title, rows, lit, note }: { title: string; rows: [string, string][]; lit: boolean; note: string }) {
  return (
    <div className={`rackp ${lit ? "lit" : ""}`}>
      <div className="rackp-h mono"><span>{title}</span><span>{note}</span></div>
      <ul>
        {rows.map(([n, d], i) => (
          <li key={n}>
            <span className="mono rackp-u">U{String(i + 1).padStart(2, "0")}</span>
            <i className="rackp-led" aria-hidden="true" />
            <code className="mono">{n}</code>
            <span className="rackp-d">{d}</span>
            <span className="mono rackp-s">{lit ? "LIVE" : "OFF"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const cryptoIds = markets.filter((m) => m.kind === "CRYPTO" && m.feedId).map((m) => m.id);

function KeyForm({ onKey }: { onKey(k: string): void }) {
  const qc = useQueryClient();
  const [label, setLabel] = useState("my agent");
  const [maxOrder, setMaxOrder] = useState("100");
  const [maxLev, setMaxLev] = useState(3);
  const [maxLoss, setMaxLoss] = useState("50");
  const [days, setDays] = useState(7);
  const [mk, setMk] = useState<string[]>(cryptoIds);
  const m = useMutation({
    mutationFn: () => post<{ key: string; id: string }>("/v1/api-keys", { label: label.trim(), maxOrderUsd: Number(maxOrder), maxLeverage: maxLev, maxDailyLossUsd: Number(maxLoss), markets: mk.length ? mk : undefined, expiresInDays: days }),
    onSuccess: (r) => { onKey(r.key); void qc.invalidateQueries({ queryKey: ["api-keys"] }); },
  });
  const valid = label.trim().length > 0 && Number(maxOrder) > 0 && Number(maxLoss) > 0;
  return (
    <form className="kform" onSubmit={(e) => { e.preventDefault(); if (valid) m.mutate(); }}>
      <label className="kf"><Lbl>Label</Lbl><input className="input" value={label} onChange={(e) => setLabel(e.target.value.slice(0, 40))} /></label>
      <div className="kf-g">
        <label className="kf"><Lbl>Max order · USD</Lbl><input className="input mono" inputMode="decimal" value={maxOrder} onChange={(e) => setMaxOrder(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        <label className="kf"><Lbl>Max daily loss · USD</Lbl><input className="input mono" inputMode="decimal" value={maxLoss} onChange={(e) => setMaxLoss(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        <label className="kf"><Lbl>Max leverage · {maxLev}×</Lbl><input type="range" min={1} max={params.leverage.CRYPTO.base} value={maxLev} onChange={(e) => setMaxLev(Number(e.target.value))} aria-valuetext={`${maxLev} times`} /></label>
        <label className="kf"><Lbl>Expires · {days} {days === 1 ? "day" : "days"}</Lbl><input type="range" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-valuetext={`${days} days`} /></label>
      </div>
      <fieldset className="kf kf-mk">
        <legend><Lbl>Markets</Lbl></legend>
        <div className="jacks">
          {markets.filter((x) => x.feedId).map((x) => (
            <button type="button" key={x.id} className={`jack ${mk.includes(x.id) ? "on" : ""}`} aria-pressed={mk.includes(x.id)} onClick={() => setMk((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : [...l, x.id]))}><i aria-hidden="true" /><span>{x.base}</span></button>
          ))}
        </div>
      </fieldset>
      <button className="key key-pink key-block" disabled={!valid || m.isPending}>{m.isPending ? "Cutting key…" : "Create trade-only key"}</button>
      {m.error && <p className="note bad" role="alert">{(m.error as Error).message}</p>}
    </form>
  );
}

function KeyList() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["api-keys"], queryFn: () => api<{ keys: ApiKey[] } | ApiKey[]>("/v1/api-keys"), retry: 1 });
  const revoke = useMutation({ mutationFn: (id: string) => del(`/v1/api-keys/${encodeURIComponent(id)}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["api-keys"] }) });
  const keys = q.data ? (Array.isArray(q.data) ? q.data : q.data.keys ?? []) : [];
  const active = (k: ApiKey) => !k.revokedAt && toMs(k.expiresAt) > Date.now();
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl">
        <caption className="sr-only">Your API keys</caption>
        <thead><tr><th scope="col">Key</th><th scope="col">Limits</th><th scope="col">Markets</th><th scope="col">Expires</th><th scope="col" className="r">Status</th></tr></thead>
        <tbody>
          {q.isLoading ? <tr><td colSpan={5}><Skel w="100%" h={14} /></td></tr>
            : q.isError ? <tr><td colSpan={5} className="etbl-none"><span className="mono">NO SIGNAL</span>Keys load from the Squawk API, which is unreachable.</td></tr>
            : keys.length === 0 ? <tr><td colSpan={5} className="etbl-none"><span className="mono">NO KEYS</span>No keys yet. Create one to let an agent trade inside your limits.</td></tr>
            : keys.map((k) => (
              <tr key={k.id}>
                <td><b>{k.label}</b>{k.prefix && <span className="mono t-muted"> {k.prefix}…</span>}<br /><span className="mono t-muted">{k.lastUsedAt ? `used ${fmtAgo(k.lastUsedAt)}` : "never used"}</span></td>
                <td className="mono">${k.maxOrderUsd} · {k.maxLeverage}× · −${k.maxDailyLossUsd}/day</td>
                <td className="mono t-muted">{k.markets?.length ? k.markets.join(" ") : "all"}</td>
                <td className="mono t-muted">{Number.isFinite(toMs(k.expiresAt)) ? new Date(toMs(k.expiresAt)).toISOString().slice(0, 10) : "—"}</td>
                <td className="r">{active(k) ? <button className="key key-ghost key-sm" disabled={revoke.isPending} onClick={() => revoke.mutate(k.id)}>Revoke</button> : <span className="mono t-muted">{k.revokedAt ? "REVOKED" : "EXPIRED"}</span>}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {revoke.error && <p className="note bad" role="alert">{(revoke.error as Error).message}</p>}
    </div>
  );
}

export function AgentsView() {
  const [mcp, setMcp] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const { signedIn } = useSignedIn();
  useEffect(() => setMcp(runtime().mcpUrl), []);
  return (
    <>
      <PageHead ch="08" kicker="Agent port" title="Agents" sub="Give an agent a key that can trade inside limits you set but can never withdraw, manage keys or chat. Revoke it and the next request fails."
        right={<Custodial />} />
      <section className="mcp" aria-labelledby="mcp-h">
        <div className="sect-h"><h2 id="mcp-h"><span className="sect-n mono">A</span>MCP patch panel</h2><span className="sect-aside mono">Streamable HTTP · one endpoint</span></div>
        <div className={`mcp-port ${mcp ? "on" : ""}`}>
          <i className="mcp-jack" aria-hidden="true" />
          <div className="mcp-port-b">
            <Lbl>Endpoint</Lbl>
            {mcp === null ? <Skel w="100%" h={40} /> : mcp ? <div className="copyfield"><code className="mono">{mcp}</code><CopyKey value={mcp} /></div> : <p className="mcp-none"><span className="mono">NOT CONFIGURED</span> No MCP endpoint is set for this site yet. When it is, its URL appears here.</p>}
          </div>
          <span className={`eqtag ${mcp ? "" : "eqtag-warn"}`}>{mcp ? "READ + TRADE" : "NO PORT"}</span>
        </div>
        <ol className="steps">
          <li>Create a trade-only key below. It is shown once: copy it somewhere safe.</li>
          <li>In an MCP client that supports <b>Streamable HTTP</b>, add a remote server with the endpoint above and the header <code className="mono">Authorization: Bearer &lt;key&gt;</code>.</li>
          <li>Read tools work without a key. Write tools use the key and stay inside its limits, e.g. “open a 3× long on BTC-USD with $50”.</li>
        </ol>
        <div className="racks">
          <ToolRack title="READ BUS" rows={READ_TOOLS} lit={!!mcp} note={mcp ? "lit · no key needed" : "lit when the port is set"} />
          <ToolRack title="WRITE BUS" rows={WRITE_TOOLS} lit={!!mcp} note={mcp ? "lit · needs a Bearer key" : "lit when the port is set"} />
        </div>
      </section>
      <div className="pg-g">
        <Section n="B" title="Cut a key" aside={<span className="eqtag">TRADE-ONLY</span>}>
          {!signedIn ? (
            <div className="standby"><span className="standby-code mono">LOCKED</span><b>Sign in to make keys</b><p>Keys act for the account you sign in with, inside the limits you set.</p><SignInKey /></div>
          ) : fresh ? (
            <div className="kshow" role="status">
              <span className="mono kshow-k">SHOWN ONCE · COPY IT NOW</span>
              <code className="mono kshow-v">{fresh}</code>
              <div className="dep-k"><CopyKey value={fresh} label="Copy key" className="key key-pink key-sm" /><button className="key key-ghost key-sm" onClick={() => setFresh(null)}>I saved it</button></div>
              <p className="muted-sm">Squawk stores only a hash. If you lose it, revoke it and cut a new one.</p>
            </div>
          ) : <KeyForm onKey={setFresh} />}
          <SpecSheet className="kspec">
            <Spec k="Can" v="place, close, copy, fade; read account" />
            <Spec k="Can never" v="withdraw, make keys, chat" tone="ok" />
            <Spec k="Expiry" v="≤ 30 days" />
          </SpecSheet>
        </Section>
        <Section n="C" title="Your keys">
          {signedIn ? <KeyList /> : <div style={{ paddingTop: 14 }}><Offline what="Signed out">Sign in to see and revoke your keys.</Offline></div>}
        </Section>
      </div>
    </>
  );
}
