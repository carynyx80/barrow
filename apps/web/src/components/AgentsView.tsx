"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { markets, params } from "@squawk/config";
import { api, del, post, type ApiKey } from "@/lib/api";
import { useSignedIn } from "@/lib/auth";
import { runtime } from "@/lib/runtime";
import { fmtAgo, toMs } from "@/lib/format";
import { Spec, SpecSheet } from "./hw";
import { CopyKey } from "./QR";
import { SignInKey } from "./SignInKey";
import { Custodial, PageHead, Section, Skel } from "./ui";

const READ_TOOLS: [string, string][] = [["list_markets", "markets and states"], ["get_market", "one market, index, feed age"], ["get_quote", "ticket math, no order"], ["get_account", "balance, held, equity"], ["get_positions", "open positions"], ["list_open_calls", "calls in their window"]];
const WRITE_TOOLS: [string, string][] = [["place_order", "open a position"], ["close_position", "flatten or cut size"], ["copy_call", "copy within 3:00"], ["fade_call", "fade within 3:00"]];

function ToolList({ title, rows, lit, note }: { title: string; rows: [string, string][]; lit: boolean; note: string }) {
  return (
    <div className="tools">
      <h3 className="tools-h">{title} <span>{note}</span></h3>
      <table className="tbl">
        <caption className="sr-only">{title}</caption>
        <thead><tr><th scope="col">Tool</th><th scope="col">Does</th><th scope="col" className="r">Status</th></tr></thead>
        <tbody>
          {rows.map(([n, d]) => (
            <tr key={n}><td><code className="mono">{n}</code></td><td>{d}</td><td className={`r ${lit ? "" : "t-muted"}`}>{lit ? "Live" : "Off"}</td></tr>
          ))}
        </tbody>
      </table>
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
      <label className="kf"><span className="lbl">Label</span><input className="input" value={label} onChange={(e) => setLabel(e.target.value.slice(0, 40))} /></label>
      <div className="kf-g">
        <label className="kf"><span className="lbl">Max order · USD</span><input className="input mono" inputMode="decimal" value={maxOrder} onChange={(e) => setMaxOrder(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        <label className="kf"><span className="lbl">Max daily loss · USD</span><input className="input mono" inputMode="decimal" value={maxLoss} onChange={(e) => setMaxLoss(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        <label className="kf"><span className="lbl">Max leverage · {maxLev}×</span><input className="range" type="range" min={1} max={params.leverage.CRYPTO.base} value={maxLev} onChange={(e) => setMaxLev(Number(e.target.value))} aria-valuetext={`${maxLev} times`} /></label>
        <label className="kf"><span className="lbl">Expires · {days} {days === 1 ? "day" : "days"}</span><input className="range" type="range" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-valuetext={`${days} days`} /></label>
      </div>
      <fieldset className="kf kf-mk">
        <legend className="lbl">Markets</legend>
        <div className="checks">
          {markets.filter((x) => x.feedId).map((x) => (
            <button type="button" key={x.id} className={`check ${mk.includes(x.id) ? "on" : ""}`} aria-pressed={mk.includes(x.id)} onClick={() => setMk((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : [...l, x.id]))}><span aria-hidden="true">{mk.includes(x.id) ? "☑" : "☐"}</span> {x.base}</button>
          ))}
        </div>
      </fieldset>
      <button className="btn btn-primary btn-block key-pink" disabled={!valid || m.isPending}>{m.isPending ? "Cutting key…" : "Create trade-only key"}</button>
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
            : q.isError ? <tr><td colSpan={5} className="tnone">Keys load from the Barrow API, which is unreachable.</td></tr>
            : keys.length === 0 ? <tr><td colSpan={5} className="tnone">No keys yet. Create one to let an agent trade inside your limits.</td></tr>
            : keys.map((k) => (
              <tr key={k.id}>
                <td><b>{k.label}</b>{k.prefix && <span className="mono t-muted"> {k.prefix}…</span>}<br /><span className="mono t-muted">{k.lastUsedAt ? `used ${fmtAgo(k.lastUsedAt)}` : "never used"}</span></td>
                <td className="mono">${k.maxOrderUsd} · {k.maxLeverage}× · −${k.maxDailyLossUsd}/day</td>
                <td className="mono t-muted">{k.markets?.length ? k.markets.join(" ") : "all"}</td>
                <td className="mono t-muted">{Number.isFinite(toMs(k.expiresAt)) ? new Date(toMs(k.expiresAt)).toISOString().slice(0, 10) : "—"}</td>
                <td className="r">{active(k) ? <button className="btn btn-sm" disabled={revoke.isPending} onClick={() => revoke.mutate(k.id)}>Revoke</button> : <span className="t-muted">{k.revokedAt ? "Revoked" : "Expired"}</span>}</td>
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
    <div className="wrap">
      <PageHead ch="08" kicker="For software" title="Agents" sub="Give an agent a key that can trade inside limits you set but can never withdraw, manage keys or chat. Revoke it and the next request fails."
        right={<Custodial />} />
      <div className="cols cols-7-5">
        <Section n="1" title="Connect over MCP" id="mcp-h" aside={<span>Streamable HTTP · one endpoint</span>}>
          <div className="endpoint">
            <span className="lbl">Endpoint</span>
            {mcp === null ? <Skel w="100%" h={40} /> : mcp ? <div className="copyfield"><code className="mono">{mcp}</code><CopyKey value={mcp} /></div> : <p className="body-s"><b>Not configured.</b> No MCP endpoint is set for this site yet. When it is, its URL appears here.</p>}
            <span className={`tag ${mcp ? "" : "tag-warn"}`}>{mcp ? "Read + trade" : "No endpoint"}</span>
          </div>
          <ol className="steps">
            <li>Create a trade-only key. It is shown once: copy it somewhere safe.</li>
            <li>In an MCP client that supports <b>Streamable HTTP</b>, add a remote server with the endpoint above and the header <code className="mono">Authorization: Bearer &lt;key&gt;</code>.</li>
            <li>Read tools work without a key. Write tools use the key and stay inside its limits, e.g. “open a 3× long on BTC-USD with $50”.</li>
          </ol>
          <ToolList title="Read tools" rows={READ_TOOLS} lit={!!mcp} note={mcp ? "no key needed" : "live once the endpoint is set"} />
          <ToolList title="Write tools" rows={WRITE_TOOLS} lit={!!mcp} note={mcp ? "need a Bearer key" : "live once the endpoint is set"} />
        </Section>
        <Section n="2" title="Make a key" id="key-h" aside={<span className="tag">Trade-only</span>}>
          {!signedIn ? (
            <div className="empty"><span className="lbl">Signed out</span><p className="empty-t">Sign in to make keys.</p><p className="empty-p">Keys act for the account you sign in with, inside the limits you set.</p><SignInKey /></div>
          ) : fresh ? (
            <div className="kshow" role="status">
              <span className="lbl">Shown once · copy it now</span>
              <code className="mono kshow-v">{fresh}</code>
              <div className="btnrow"><CopyKey value={fresh} label="Copy key" className="btn btn-primary btn-sm" /><button className="btn btn-sm" onClick={() => setFresh(null)}>I saved it</button></div>
              <p className="body-s">Barrow stores only a hash. If you lose it, revoke it and make a new one.</p>
            </div>
          ) : <KeyForm onKey={setFresh} />}
          <SpecSheet className="kspec">
            <Spec k="Can" v="place, close, copy, fade; read account" />
            <Spec k="Can never" v="withdraw, make keys, chat" />
            <Spec k="Expiry" v="≤ 30 days" />
          </SpecSheet>
        </Section>
      </div>
      <Section n="3" title="Your keys" id="keys-h">
        {signedIn ? <KeyList /> : <p className="body-s">Sign in to see and revoke your keys.</p>}
      </Section>
    </div>
  );
}
