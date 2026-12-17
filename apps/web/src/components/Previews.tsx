"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useBalance, useReadContracts } from "wagmi";
import { tokens } from "@squawk/config";
import { api } from "@/lib/api";
import { explorerAddr, runtime } from "@/lib/runtime";
import { short } from "@/lib/format";
import { Grille } from "./Mark";
import { Empty, NotAdvice, Offline, PageHead, Section, Skel, StageNote, Unaudited } from "./ui";

const balTokens = tokens.filter((t) => t.enabled && (t.role === "collateral" || t.role === "spot"));

export function PortfolioView() {
  const { address, isConnected } = useAccount();
  const eth = useBalance({ address, query: { enabled: !!address } });
  const bals = useReadContracts({
    contracts: balTokens.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [address ?? "0x0000000000000000000000000000000000000000"] as const })),
    query: { enabled: !!address },
  });
  return (
    <>
      <PageHead kicker="Me" title="Portfolio" sub="Your wallet owns a Squawk account. Only the owner can withdraw from it. Until the account factory is deployed, this page reads your wallet directly from the chain." right={<Unaudited />} />
      {!isConnected ? (
        <Empty title="Connect a wallet" >Balances are read live from Robinhood Chain for the connected address. Nothing is stored.</Empty>
      ) : (
        <>
          <div className="g3">
            <div className="stat"><small>Owner wallet</small><b style={{ fontSize: 15 }}><a className="xlink mono" href={explorerAddr(address!)} target="_blank" rel="noopener noreferrer">{short(address, 8, 6)}</a></b></div>
            <div className="stat"><small>Squawk account</small><b className="none">Factory not deployed yet</b></div>
            <div className="stat"><small>ETH for gas</small>{eth.isLoading ? <Skel w={100} h={22} /> : eth.data ? <b>{Number(formatUnits(eth.data.value, 18)).toLocaleString("en-US", { maximumFractionDigits: 6 })}</b> : <b className="none">Read failed</b>}</div>
          </div>
          <Section title="Wallet balances" aside={<span>Live reads · allow-listed tokens</span>}>
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>Token</th><th className="r">Balance</th><th>Address</th></tr></thead>
              <tbody>{balTokens.map((t, i) => {
                const r = bals.data?.[i];
                return (
                  <tr key={t.address}>
                    <td><b style={{ color: "var(--text)" }}>{t.symbol}</b> <span className="muted-sm">{t.name}</span></td>
                    <td className="r mono">{bals.isLoading ? <Skel w={80} /> : r?.status === "success" ? Number(formatUnits(r.result as bigint, t.decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 }) : "—"}</td>
                    <td className="addr"><a href={explorerAddr(t.address)} target="_blank" rel="noopener noreferrer">{short(t.address)}</a></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          </Section>
        </>
      )}
      <div className="g2" style={{ marginTop: 32 }}>
        <Section title="Positions"><Empty title="No positions">Perp positions appear here, each with its own isolated margin, once stage 2 ships.</Empty></Section>
        <Section title="Copy history & payouts"><Empty title="Nothing copied yet">Every copy, fade and caller payout will be listed with its transaction link.</Empty></Section>
      </div>
    </>
  );
}

export function VaultView() {
  const q = useQuery({ queryKey: ["vault"], queryFn: () => api<{ contractsDeployed: boolean }>("/v1/vault"), retry: 1 });
  return (
    <>
      <StageNote stage={2} live={!!q.data?.contractsDeployed} />
      <PageHead kicker="Liquidity" title="LP vault" sub="One USDG vault takes the other side of every perp. Profit caps are reserved at open, so the vault is solvent by construction. Withdrawals wait 24 hours so LPs can't dodge known trader wins." right={<Unaudited />} />
      {q.isError && <Offline what="API offline">Vault state comes from the API and the chain.</Offline>}
      <div className="g3" style={{ marginTop: 16 }}>
        {["Net asset value", "Utilisation", "Insurance pot", "Reserved profit", "Open interest", "Bad debt"].map((k) => (
          <div key={k} className="stat"><small>{k}</small><b className="none">{q.isLoading ? <Skel w={90} h={18} /> : "Not deployed"}</b></div>
        ))}
      </div>
      <Section title="How the vault stays solvent">
        <ul className="kv-list panel-2">
          <li><span>Profit cap per position</span><em>9× margin, reserved at open</em></li>
          <li><span>Max reserved vs assets</span><em>80%</em></li>
          <li><span>Withdrawal cooldown</span><em>24 h, claimed at NAV</em></li>
          <li><span>Bad debt order</span><em>insurance first, then vault</em></li>
          <li><span>Deposit cap at launch</span><em>$500k total</em></li>
        </ul>
      </Section>
    </>
  );
}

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

export function LiveView() {
  const probe = useStreamsProbe();
  const p = probe.data;
  return (
    <>
      <StageNote stage={2} live={false}>Live streams are a stage 2 preview and stay off until legal sign-off.</StageNote>
      <PageHead kicker="On air" title="Live" sub="Traders stream their desk. Every call they post rides on the video as a lower-third you can copy or fade, driven by chain events, so editing the video can't fake one." />
      <div className="streams-strip" style={{ padding: 32 }}>
        <span className="onair big">OFF AIR</span>
        <div><b>Nobody&apos;s on air yet.</b><p>When a stream starts, it shows here with its Gang, its open calls and a persistent disclosure: streamers are paid when you copy.</p></div>
        <Grille className="grille-bg" cols={18} rows={7} gap={12} />
      </div>
      <div style={{ marginTop: 16 }}>
        {probe.url === null || probe.isLoading ? <Skel w={280} h={44} r={14} />
          : !probe.url || p?.state === "off" ? <Offline what="Stream service not deployed">No stream service is configured for this site, so nobody can go live.</Offline>
          : p?.state === "down" ? <Offline what="Stream service unreachable">The stream service did not answer. Nothing is shown rather than a fake room. <button className="mini" onClick={() => void probe.refetch()}>Retry</button></Offline>
          : p?.state === "unconfigured" ? <Offline what="Streams not configured">The stream service is running but has no video credentials yet ({p.message}). Going live stays off until it does.</Offline>
          : p?.state === "up" ? <div className="note info" role="status" style={{ margin: 0 }}>Stream service online · {p.streams.length} live {p.streams.length === 1 ? "room" : "rooms"}.</div>
          : null}
      </div>
      <div className="badges" style={{ marginTop: 16 }}><NotAdvice>Not advice · Squawk pays streamers when you copy</NotAdvice><span className="badge">18+</span></div>
    </>
  );
}

export function LeaderboardView() {
  const q = useQuery({ queryKey: ["leaderboard", "7d"], queryFn: () => api<{ rows: unknown[]; contractsDeployed: boolean; formula: string }>("/v1/leaderboard?window=7d"), retry: 1 });
  return (
    <>
      <StageNote stage={2} live={!!q.data?.contractsDeployed} />
      <PageHead kicker="Callers" title="Leaderboard" sub="Ranked only from on-chain fills and closes at index prices, computed by the indexer. No self-reported PnL, no screenshots. Flagged sybil activity is excluded." right={<NotAdvice />} />
      {q.isError ? <Offline what="API offline">The leaderboard is computed by the API.</Offline>
        : q.isLoading ? <Skel w="100%" h={120} r={18} />
        : (q.data?.rows ?? []).length === 0 ? <Empty title="No ranked callers yet">The board fills from real calls once the contracts are live.</Empty> : null}
      {q.data?.formula && (
        <Section title="Formula"><pre className="panel-2 mono" style={{ whiteSpace: "pre-wrap", fontSize: 13, color: "var(--text-2)", margin: 0 }}>{q.data.formula}</pre></Section>
      )}
      <p className="muted-sm" style={{ marginTop: 16 }}>Full method: <Link className="xlink" href="/docs/leaderboard">how the board is computed</Link>.</p>
    </>
  );
}

const READ_TOOLS = ["list_markets", "get_market", "get_quote", "get_account", "get_positions", "list_open_calls", "get_session_limits"];
const WRITE_TOOLS = ["place_order", "reduce_position", "close_position", "copy_call", "fade_call"];

function CopyField({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copyfield">
      <code className="mono">{value}</code>
      <button className="mini" onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} aria-label="Copy endpoint URL">{done ? "Copied" : "Copy"}</button>
    </div>
  );
}

export function AgentsView() {
  const [mcp, setMcp] = useState<string | null>(null);
  useEffect(() => setMcp(runtime().mcpUrl), []);
  return (
    <>
      <StageNote stage={3} live={false}>Agents are a stage 3 preview. Read tools work today; trading tools stay disabled until the contracts and session keys deploy.</StageNote>
      <PageHead kicker="Agent port" title="Agents" sub="Give an agent a key that can trade but can never withdraw. Every limit lives on-chain, and you can revoke it in the next block." right={<Unaudited />} />
      <div className="g2">
        <section className="panel-2" aria-labelledby="mcp-h">
          <div className="panel-h"><h3 id="mcp-h">Connect an MCP client</h3>{mcp ? <span className="badge">read-only</span> : null}</div>
          {mcp === null ? <Skel w="100%" h={40} r={12} /> : !mcp ? (
            <Offline what="Agent port not deployed">No MCP endpoint is configured for this site yet. When it is, its URL appears here.</Offline>
          ) : (
            <>
              <p className="muted-sm" style={{ marginTop: 0 }}>One endpoint, Streamable HTTP transport.</p>
              <CopyField value={mcp} />
              <ol className="steps">
                <li>Use an MCP client that supports the <b>Streamable HTTP</b> transport.</li>
                <li>Add a remote MCP server with the URL above. No key is needed for read tools.</li>
                <li>Ask it for a market or a quote, e.g. “quote a 5× long on BTC-USD with $100”.</li>
              </ol>
              <p className="muted-sm">Exact menu names differ between clients; check your client&apos;s documentation for where remote servers are added.</p>
            </>
          )}
          <div className="tools">
            <div><small className="muted-sm">Read tools · live</small><ul>{READ_TOOLS.map((t) => <li key={t} className="mono">{t}</li>)}</ul></div>
            <div><small className="muted-sm">Write tools · disabled until contracts deploy</small><ul>{WRITE_TOOLS.map((t) => <li key={t} className="mono off">{t}</li>)}</ul></div>
          </div>
        </section>
        <section className="panel-2">
          <div className="panel-h"><h3>Grant a session key</h3><span className="badge badge-warn">not live</span></div>
          <ul className="kv-list">
            <li><span>Markets</span><em>allow-list you choose</em></li>
            <li><span>Max order</span><em>tier cap, $500 at tier 0</em></li>
            <li><span>Max leverage</span><em>≤ your own max</em></li>
            <li><span>Max daily loss</span><em>$200 at tier 0</em></li>
            <li><span>Max slippage</span><em>you set it</em></li>
            <li><span>Expiry</span><em>≤ 30 days</em></li>
            <li><span>Withdraw rights</span><em className="pink">none, by construction</em></li>
          </ul>
          <button className="cta" disabled style={{ marginTop: 16 }}>Session manager not deployed yet</button>
          <Empty title="No keys yet" grille={false}>Your keys and their audit log will appear here.</Empty>
        </section>
      </div>
    </>
  );
}
