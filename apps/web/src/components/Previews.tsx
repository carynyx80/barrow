"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useBalance, useReadContracts } from "wagmi";
import { params, tokens } from "@squawk/config";
import { api } from "@/lib/api";
import { explorerAddr, runtime } from "@/lib/runtime";
import { short } from "@/lib/format";
import { Lbl, Spec, SpecSheet, Tally } from "./hw";
import { NotAdvice, Offline, PageHead, Section, Skel, StageNote, Unaudited } from "./ui";

/* ---------------------------------------------------------------- instruments */

/** Analogue gauge. With no value the needle rests at the stop and the readout shows a dash: nothing is invented. */
function Gauge({ label, unit, value, max = 1, readout, note }: { label: string; unit: string; value: number | null; max?: number; readout: string; note: string }) {
  const a0 = -120, a1 = 120;
  const frac = value === null ? 0 : Math.max(0, Math.min(1, value / max));
  const ang = a0 + (a1 - a0) * frac;
  const pt = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return [100 + r * Math.cos(t), 100 + r * Math.sin(t)]; };
  const arc = (r: number) => { const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r); return `M${x0} ${y0} A${r} ${r} 0 1 1 ${x1} ${y1}`; };
  const [nx, ny] = pt(ang, 70);
  return (
    <figure className="gauge" aria-label={`${label}: ${value === null ? "no reading" : readout}`}>
      <svg viewBox="0 0 200 150" aria-hidden="true">
        <path d={arc(82)} className="g-arc" />
        {Array.from({ length: 25 }, (_, i) => { const d = a0 + (i * (a1 - a0)) / 24; const [x0, y0] = pt(d, 82); const [x1, y1] = pt(d, i % 6 === 0 ? 70 : 76); return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={i % 6 === 0 ? "g-tk maj" : "g-tk"} />; })}
        <line x1={100} y1={100} x2={nx} y2={ny} className={`g-needle ${value === null ? "rest" : ""}`} />
        <circle cx={100} cy={100} r={5} className="g-hub" />
      </svg>
      <figcaption>
        <Lbl>{label}</Lbl>
        <b className="mono">{readout}</b>
        <span className="mono g-unit">{unit} · {note}</span>
      </figcaption>
    </figure>
  );
}

/** A vertical fader parked at zero, with a cap marker. */
function FaderGauge({ label, capPct, capLabel, value }: { label: string; capPct: number; capLabel: string; value: number | null }) {
  const v = value ?? 0;
  return (
    <figure className="vfad" aria-label={`${label}: ${value === null ? "no reading" : `${v}%`}, cap ${capPct}%`}>
      <div className="vfad-track" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => <i key={i} style={{ bottom: `${i * 10}%` }} className="vfad-tick"><span className="mono">{i % 2 === 0 ? 100 - (10 - i) * 10 : ""}</span></i>)}
        <span className="vfad-cap" style={{ bottom: `${capPct}%` }}><span className="mono">{capLabel}</span></span>
        <span className="vfad-cap-zone" style={{ bottom: `${capPct}%` }} />
        <span className="vfad-knob" style={{ bottom: `${v}%` }} />
      </div>
      <figcaption><Lbl>{label}</Lbl><b className="mono">{value === null ? "—" : `${v}%`}</b></figcaption>
    </figure>
  );
}

/** Seven-segment style readout plate with no reading. */
function Plate({ k, v, sub }: { k: string; v: ReactNode; sub?: string }) {
  return (
    <div className="plate">
      <Lbl>{k}</Lbl>
      <b className="seg7">{v === null ? <><span className="seg7-off" data-ghost="888,888" aria-hidden="true" /><span className="sr-only">no reading</span></> : v}</b>
      {sub && <span className="mono">{sub}</span>}
    </div>
  );
}

function EmptyTable({ caption, cols, code, children }: { caption: string; cols: string[]; code: string; children: ReactNode }) {
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl etbl">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{cols.map((c, i) => <th key={c} scope="col" className={i > 0 ? "r" : ""}>{c}</th>)}</tr></thead>
        <tbody><tr><td colSpan={cols.length} className="etbl-none"><span className="mono">{code}</span>{children}</td></tr></tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------- portfolio */

const balTokens = tokens.filter((t) => t.enabled && (t.role === "collateral" || t.role === "spot"));
const fmtBal = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 2 : 6 });

export function PortfolioView() {
  const { address, isConnected } = useAccount();
  const eth = useBalance({ address, query: { enabled: !!address } });
  const bals = useReadContracts({
    contracts: balTokens.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [address ?? "0x0000000000000000000000000000000000000000"] as const })),
    query: { enabled: !!address },
  });
  const held = balTokens.map((t, i) => {
    const r = bals.data?.[i];
    return { t, v: r?.status === "success" ? Number(formatUnits(r.result as bigint, t.decimals)) : null };
  });
  const nonZero = held.filter((h) => h.v !== null && h.v > 0).length;
  return (
    <>
      <PageHead ch="ME" kicker="Your desk" title="Portfolio" sub="Your wallet owns a Squawk account. Only the owner can withdraw from it. Until the account factory is deployed, this page reads your wallet directly from the chain." right={<Unaudited />} />
      <div className="desk">
        <div className={`desk-slot ${isConnected ? "on" : ""}`}>
          <span className="mono desk-k">01 · OWNER WALLET</span>
          {isConnected ? <a className="xlink mono desk-v" href={explorerAddr(address!)} target="_blank" rel="noopener noreferrer">{short(address, 8, 6)}</a> : <b className="desk-v none">No wallet patched in</b>}
          <span className="mono desk-s">{isConnected ? "connected · live reads" : "connect from the top bar"}</span>
        </div>
        <div className="desk-slot empty">
          <span className="mono desk-k">02 · SQUAWK ACCOUNT</span>
          <b className="desk-v none">Factory not deployed</b>
          <span className="mono desk-s">S1 · appears here once deployed</span>
        </div>
        <div className={`desk-slot ${isConnected ? "on" : ""}`}>
          <span className="mono desk-k">03 · ETH FOR GAS</span>
          {!isConnected ? <b className="desk-v none">—</b> : eth.isLoading ? <Skel w={120} h={32} /> : eth.data ? <b className="desk-v mono">{fmtBal(Number(formatUnits(eth.data.value, 18)))}</b> : <b className="desk-v none">Read failed</b>}
          <span className="mono desk-s">native balance</span>
        </div>
      </div>

      <Section n="A" title="Wallet balances" aside={<span className="mono">{isConnected ? `${nonZero}/${balTokens.length} held · live reads` : "allow-listed tokens · connect to read"}</span>}>
        <ul className="bals">
          {held.map(({ t, v }) => (
            <li key={t.address} className={v !== null && v > 0 ? "on" : ""}>
              <i className="bals-led" aria-hidden="true" />
              <b>{t.symbol}</b>
              <span className="t-muted bals-n">{t.name}</span>
              <span className="mono bals-v">{!isConnected ? "—" : bals.isLoading ? <Skel w={70} /> : v === null ? "read failed" : fmtBal(v)}</span>
              <a className="mono bals-a" href={explorerAddr(t.address)} target="_blank" rel="noopener noreferrer">{short(t.address)}<span className="sr-only"> {t.symbol} token contract</span></a>
            </li>
          ))}
        </ul>
      </Section>
      <div className="pg-g">
        <Section n="B" title="Positions">
          <EmptyTable caption="Open positions" cols={["Market", "Side", "Size", "Entry", "PnL"]} code="FLAT">Perp positions appear here with their own isolated margin once stage 2 ships.</EmptyTable>
        </Section>
        <Section n="C" title="Copies & payouts">
          <EmptyTable caption="Copies and payouts" cols={["Call", "Action", "Size", "Result", "Tx"]} code="NONE">Every copy, fade and caller payout will be listed with its transaction link.</EmptyTable>
        </Section>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- vault */

export function VaultView() {
  const q = useQuery({ queryKey: ["vault"], queryFn: () => api<{ contractsDeployed: boolean }>("/v1/vault"), retry: 1 });
  const note = q.isError ? "API offline" : "not deployed";
  return (
    <>
      <PageHead ch="07" kicker="Liquidity" title="LP vault" sub="One USDG vault takes the other side of every perp. Profit caps are reserved at open, so the vault is solvent by construction. Withdrawals wait 24 hours so LPs can't dodge known trader wins."
        right={<Unaudited />} meta={<StageNote stage={2} live={!!q.data?.contractsDeployed}>Vault contracts are not deployed. Every instrument below rests at zero until they are.</StageNote>} />
      {q.isError && <div className="pg-row"><Offline what="API offline">Vault state comes from the API and the chain.</Offline></div>}
      <div className="panel">
        <div className="panel-main">
          <Gauge label="Net asset value" unit="USDG" value={null} readout="—" note={note} />
          <Gauge label="Share price" unit="USDG / share" value={null} readout="—" note={note} />
          <FaderGauge label="Utilisation" capPct={80} capLabel="80% CAP" value={null} />
        </div>
        <div className="panel-plates">
          <Plate k="Insurance pot" v={null} sub="USDG · not deployed" />
          <Plate k="Reserved profit" v={null} sub="USDG · not deployed" />
          <Plate k="Open interest" v={null} sub="USDG · not deployed" />
          <Plate k="Bad debt" v={null} sub="USDG · not deployed" />
        </div>
      </div>
      <div className="pg-g g-48">
        <Section n="A" title="Solvency, by construction">
          <SpecSheet>
            <Spec k="Profit cap per position" v={`${params.profitCapMultiple.value}× margin, reserved at open`} />
            <Spec k="Max reserved vs assets" v="80%" />
            <Spec k="Withdrawal cooldown" v="24 h, claimed at NAV" />
            <Spec k="Bad debt order" v="insurance first, then vault" />
            <Spec k="Deposit cap at launch" v="$500k total" />
          </SpecSheet>
        </Section>
        <Section n="B" title="Deposit">
          <div className="standby">
            <span className="standby-code mono">LOCKED</span>
            <b>Deposits open with stage 2</b>
            <p>The vault contract, its cooldown and its caps are on the <Link className="xlink" href="/proof">Proof</Link> list as not deployed. Nothing here takes funds today.</p>
            <button className="key key-label" disabled>VAULT NOT DEPLOYED</button>
          </div>
        </Section>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- live */

type StreamsProbe = { state: "off" } | { state: "down" } | { state: "unconfigured"; message: string } | { state: "up"; streams: unknown[] };

function useStreamsProbe() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => setUrl(runtime().streamsUrl), []);
  const q = useQuery({
    queryKey: ["streams-probe", url],
    enabled: url !== null,
    retry: 0,
    refetchInterval: 60_000,
    queryFn: async (): Promise<StreamsProbe> => {
      if (!url) return { state: "off" };
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      try {
        const r = await fetch(`${url}/v1/streams`, { signal: ctrl.signal });
        let j: { message?: string; error?: string; streams?: unknown[] } = {};
        try { j = await r.json(); } catch { /* not json */ }
        if (r.status === 503) return { state: "unconfigured", message: j.message ?? j.error ?? "Streams not configured" };
        if (!r.ok) return { state: "down" };
        return { state: "up", streams: Array.isArray(j.streams) ? j.streams : [] };
      } catch {
        return { state: "down" };
      } finally {
        clearTimeout(t);
      }
    },
  });
  return { url, ...q };
}

function Bars() {
  return (
    <span className="bars" aria-hidden="true">
      <span className="bars-top">{["#bdbdc2", "#a4a4aa", "#8a8a91", "#ff37c7", "#6e6e75", "#55555b", "#3c3c41"].map((c) => <i key={c} style={{ background: c }} />)}</span>
      <span className="bars-mid">{["#2a2a2e", "#000", "#3c3c41", "#000", "#55555b", "#000", "#6e6e75"].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
      <span className="bars-low"><i /><i /><i /><i /></span>
    </span>
  );
}

export function LiveView() {
  const probe = useStreamsProbe();
  const p = probe.data;
  const up = p?.state === "up";
  const n = up ? (p as { streams: unknown[] }).streams.length : 0;
  const svc = probe.url === null || probe.isLoading ? "PROBING" : !probe.url || p?.state === "off" ? "NOT DEPLOYED" : p?.state === "down" ? "UNREACHABLE" : p?.state === "unconfigured" ? "NO CREDENTIALS" : up ? "ONLINE" : "—";
  return (
    <>
      <PageHead ch="05" kicker="On air" title="Live" sub="Traders stream their desk. Every call they post rides on the video as a lower-third you can copy or fade, driven by chain events, so editing the video can't fake one."
        right={<><NotAdvice>NOT ADVICE · SQUAWK PAYS STREAMERS WHEN YOU COPY</NotAdvice><span className="eqtag">18+</span></>}
        meta={<StageNote stage={2} live={false}>Live streams stay off until legal sign-off.</StageNote>} />
      <section className="wall" aria-label="Multiview">
        <div className="tile pgm-tile">
          <div className="tile-bar mono"><span><Tally on={false} size="sm" label="PGM" /></span><span>{up ? `${n} ${n === 1 ? "room" : "rooms"}` : "no feed"}</span></div>
          <div className="tile-screen">
            <Bars />
            <div className="tile-msg">
              <span className="mono nosig-big">NO SIGNAL</span>
              <b>Nobody&apos;s on air yet.</b>
              <p>When a stream starts it shows here with its Gang, its open calls, and a standing disclosure: streamers are paid when you copy.</p>
            </div>
          </div>
          <div className="tile-third mono" aria-hidden="true"><span>LOWER THIRD</span><span>calls ride here, from chain events</span></div>
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="tile" aria-hidden="true">
            <div className="tile-bar mono"><span>IN {String(i + 1).padStart(2, "0")}</span><span>—</span></div>
            <div className="tile-screen"><Bars /><span className="mono tile-ns">NO SIGNAL</span></div>
          </div>
        ))}
      </section>
      <div className="pg-g g-84">
        <Section n="A" title="Stream service" aside={<span className={`eqtag ${up ? "" : "eqtag-warn"}`}>{svc}</span>}>
          <div style={{ paddingTop: 14 }}>
            {probe.url === null || probe.isLoading ? <Skel w={280} h={44} />
              : !probe.url || p?.state === "off" ? <Offline what="Stream service not deployed">No stream service is configured for this site, so nobody can go live.</Offline>
              : p?.state === "down" ? <Offline what="Stream service unreachable">The stream service did not answer. Nothing is shown rather than a fake room. <button className="linkbtn" onClick={() => void probe.refetch()}>Retry</button></Offline>
              : p?.state === "unconfigured" ? <Offline what="Streams not configured">The stream service is running but has no video credentials yet ({p.message}). Going live stays off until it does.</Offline>
              : up ? <p className="note info" role="status">Stream service online · {n} live {n === 1 ? "room" : "rooms"}.</p>
              : null}
          </div>
        </Section>
        <Section n="B" title="On the wall">
          <SpecSheet>
            <Spec k="Inputs" v="one per live room" />
            <Spec k="Lower third" v="calls from chain events" />
            <Spec k="Disclosure" v="always on screen" />
            <Spec k="Age gate" v="18+" />
          </SpecSheet>
        </Section>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- board */

export function LeaderboardView() {
  const q = useQuery({ queryKey: ["leaderboard", "7d"], queryFn: () => api<{ rows: unknown[]; contractsDeployed: boolean; formula: string }>("/v1/leaderboard?window=7d"), retry: 1 });
  const empty = !q.isLoading && !q.isError && (q.data?.rows ?? []).length === 0;
  return (
    <>
      <PageHead ch="06" kicker="Callers · 7 days" title="Board" sub="Ranked only from on-chain fills and closes at index prices, computed by the indexer. No self-reported PnL, no screenshots. Flagged sybil activity is excluded."
        right={<NotAdvice />} meta={<StageNote stage={2} live={!!q.data?.contractsDeployed} />} />
      <div className="pg-g g-84">
        <Section n="A" title="Standings" aside={<span className="mono">window 7d</span>}>
          {q.isError ? <div style={{ paddingTop: 14 }}><Offline what="API offline">The board is computed by the API.</Offline></div> : (
            <div className="tbl-wrap" tabIndex={0}>
              <table className="tbl board">
                <caption className="sr-only">Caller standings, 7 days</caption>
                <thead><tr><th scope="col">#</th><th scope="col">Caller</th><th scope="col" className="r">Calls</th><th scope="col" className="r">Copied volume</th><th scope="col" className="r">Copier PnL</th><th scope="col" className="r">Hit rate</th></tr></thead>
                <tbody>
                  {q.isLoading ? <tr><td colSpan={6}><Skel w="100%" h={14} /></td></tr> : empty ? (
                    <tr><td colSpan={6} className="etbl-none"><span className="mono">EMPTY BOARD</span>No ranked callers yet. The board fills from real calls once the contracts are live. No row is ever back-filled.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
          {empty && <ol className="ranks" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <li key={i}><span className="mono">{String(i + 1).padStart(2, "0")}</span><i /></li>)}</ol>}
        </Section>
        <Section n="B" title="Formula" aside={<span className="mono">served by the API</span>}>
          <div className="formula-card">
            <div className="fc-h mono"><span>SPEC · RANKING</span><span>REV {q.data ? "API" : "—"}</span></div>
            <SpecSheet>
              <Spec k="Source" v="on-chain fills & closes" />
              <Spec k="Price" v="index, never mark" />
              <Spec k="Volume" v="copied, 7d / 30d" />
              <Spec k="Copier outcome" v="median PnL at close" />
              <Spec k="Hit rate" v="index moved the called way at +1 h" />
              <Spec k="Excluded" v="sybil-flagged copiers" />
            </SpecSheet>
            {q.data?.formula ? <p className="fc-q">{q.data.formula}</p> : <p className="fc-q t-muted">{q.isLoading ? "Reading…" : "Formula text unavailable while the API is offline."}</p>}
          </div>
          <p className="muted-sm" style={{ marginTop: 14 }}>Full method: <Link className="xlink" href="/docs/leaderboard">how the board is computed</Link>.</p>
        </Section>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- agents */

const READ_TOOLS: [string, string][] = [["list_markets", "markets and states"], ["get_market", "one market, index, feed age"], ["get_quote", "ticket math, no order"], ["get_account", "account summary"], ["get_positions", "open positions"], ["list_open_calls", "calls in their window"], ["get_session_limits", "your key's caps"]];
const WRITE_TOOLS: [string, string][] = [["place_order", "open a position"], ["reduce_position", "cut size"], ["close_position", "flatten"], ["copy_call", "copy within 3:00"], ["fade_call", "fade within 3:00"]];

function CopyField({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copyfield">
      <code className="mono">{value}</code>
      <button className="key key-ghost key-sm" onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} aria-label="Copy endpoint URL">{done ? "Copied" : "Copy"}</button>
    </div>
  );
}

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

export function AgentsView() {
  const [mcp, setMcp] = useState<string | null>(null);
  useEffect(() => setMcp(runtime().mcpUrl), []);
  return (
    <>
      <PageHead ch="08" kicker="Agent port" title="Agents" sub="Give an agent a key that can trade but can never withdraw. Every limit lives on-chain, and you can revoke it in the next block."
        right={<Unaudited />} meta={<StageNote stage={3} live={false}>Read tools work today; trading tools stay off until the contracts and session keys deploy.</StageNote>} />
      <section className="mcp" aria-labelledby="mcp-h">
        <div className="sect-h"><h2 id="mcp-h"><span className="sect-n mono">A</span>MCP patch panel</h2><span className="sect-aside mono">Streamable HTTP · one endpoint</span></div>
        <div className={`mcp-port ${mcp ? "on" : ""}`}>
          <i className="mcp-jack" aria-hidden="true" />
          <div className="mcp-port-b">
            <Lbl>Endpoint</Lbl>
            {mcp === null ? <Skel w="100%" h={40} /> : mcp ? <CopyField value={mcp} /> : <p className="mcp-none"><span className="mono">NOT CONFIGURED</span> No MCP endpoint is set for this site yet. When it is, its URL appears here.</p>}
          </div>
          <span className={`eqtag ${mcp ? "" : "eqtag-warn"}`}>{mcp ? "READ-ONLY" : "NO PORT"}</span>
        </div>
        {mcp && (
          <ol className="steps">
            <li>Use an MCP client that supports the <b>Streamable HTTP</b> transport.</li>
            <li>Add a remote MCP server with the URL above. No key is needed for read tools.</li>
            <li>Ask it for a market or a quote, e.g. “quote a 5× long on BTC-USD with $100”.</li>
          </ol>
        )}
        <div className="racks">
          <ToolRack title="READ BUS" rows={READ_TOOLS} lit={!!mcp} note={mcp ? "lit · live today" : "lit when the port is set"} />
          <ToolRack title="WRITE BUS" rows={WRITE_TOOLS} lit={false} note="dark · off until deploy" />
        </div>
      </section>
      <div className="pg-g">
        <Section n="B" title="Session key scope" aside={<span className="eqtag eqtag-warn">NOT LIVE</span>}>
          <SpecSheet>
            <Spec k="Markets" v="allow-list you choose" />
            <Spec k="Max order" v="tier cap, $500 at tier 0" />
            <Spec k="Max leverage" v="≤ your own max" />
            <Spec k="Max daily loss" v="$200 at tier 0" />
            <Spec k="Max slippage" v="you set it" />
            <Spec k="Expiry" v="≤ 30 days" />
            <Spec k="Withdraw rights" v="none, by construction" />
          </SpecSheet>
          <button className="key key-label key-block" disabled style={{ marginTop: 18 }}>SESSION MANAGER NOT DEPLOYED</button>
        </Section>
        <Section n="C" title="Keys & audit log">
          <EmptyTable caption="Session keys" cols={["Key", "Scope", "Expires", "Status"]} code="NO KEYS">Your keys and every action they take will be listed here, revocable in the next block.</EmptyTable>
        </Section>
      </div>
    </>
  );
}
