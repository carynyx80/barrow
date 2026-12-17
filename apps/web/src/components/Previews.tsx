"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useBalance, useReadContracts } from "wagmi";
import { params, tokens } from "@squawk/config";
import { api } from "@/lib/api";
import { explorerAddr, runtime } from "@/lib/runtime";
import { short } from "@/lib/format";
import { Lbl, Spec, SpecSheet, Tally } from "./hw";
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
      <PageHead ch="ME" kicker="Your desk" title="Portfolio" sub="Your wallet owns a Squawk account. Only the owner can withdraw from it. Until the account factory is deployed, this page reads your wallet directly from the chain." right={<Unaudited />} />
      {!isConnected ? (
        <div className="pg-row"><Empty title="Connect a wallet" code="NO WALLET">Balances are read live from Robinhood Chain for the connected address. Nothing is stored.</Empty></div>
      ) : (
        <>
          <div className="readouts">
            <div className="readout"><Lbl>Owner wallet</Lbl><a className="xlink mono" href={explorerAddr(address!)} target="_blank" rel="noopener noreferrer">{short(address, 8, 6)}</a></div>
            <div className="readout"><Lbl>Squawk account</Lbl><b className="none">Factory not deployed yet</b></div>
            <div className="readout"><Lbl>ETH for gas</Lbl>{eth.isLoading ? <Skel w={100} h={36} /> : eth.data ? <b>{Number(formatUnits(eth.data.value, 18)).toLocaleString("en-US", { maximumFractionDigits: 6 })}</b> : <b className="none">Read failed</b>}</div>
          </div>
          <Section n="A" title="Wallet balances" aside={<span className="mono">Live reads · allow-listed tokens</span>}>
            <div className="tbl-wrap" tabIndex={0}><table className="tbl">
              <thead><tr><th>Token</th><th className="r">Balance</th><th>Address</th></tr></thead>
              <tbody>{balTokens.map((t, i) => {
                const r = bals.data?.[i];
                return (
                  <tr key={t.address}>
                    <td><b>{t.symbol}</b> <span className="t-muted">{t.name}</span></td>
                    <td className="r mono">{bals.isLoading ? <Skel w={80} /> : r?.status === "success" ? Number(formatUnits(r.result as bigint, t.decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 }) : "—"}</td>
                    <td className="addr"><a href={explorerAddr(t.address)} target="_blank" rel="noopener noreferrer">{short(t.address)}</a></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          </Section>
        </>
      )}
      <div className="pg-g">
        <Section n="B" title="Positions"><Empty title="No positions" code="FLAT">Perp positions appear here, each with its own isolated margin, once stage 2 ships.</Empty></Section>
        <Section n="C" title="Copies & payouts"><Empty title="Nothing copied yet" code="FLAT">Every copy, fade and caller payout will be listed with its transaction link.</Empty></Section>
      </div>
    </>
  );
}

export function VaultView() {
  const q = useQuery({ queryKey: ["vault"], queryFn: () => api<{ contractsDeployed: boolean }>("/v1/vault"), retry: 1 });
  return (
    <>
      <PageHead ch="07" kicker="Liquidity" title="LP vault" sub="One USDG vault takes the other side of every perp. Profit caps are reserved at open, so the vault is solvent by construction. Withdrawals wait 24 hours so LPs can't dodge known trader wins."
        right={<Unaudited />} meta={<StageNote stage={2} live={!!q.data?.contractsDeployed}>Vault contracts are not deployed. Every readout below stays empty until they are.</StageNote>} />
      {q.isError && <div className="pg-row"><Offline what="API offline">Vault state comes from the API and the chain.</Offline></div>}
      <div className="readouts">
        {["Net asset value", "Utilisation", "Insurance pot", "Reserved profit", "Open interest", "Bad debt"].map((k) => (
          <div key={k} className="readout"><Lbl>{k}</Lbl>{q.isLoading ? <Skel w={90} h={22} /> : <b className="none">Not deployed</b>}</div>
        ))}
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
  const up = p?.state === "up";
  return (
    <>
      <PageHead ch="05" kicker="On air" title="Live" sub="Traders stream their desk. Every call they post rides on the video as a lower-third you can copy or fade, driven by chain events, so editing the video can't fake one."
        right={<><NotAdvice>NOT ADVICE · SQUAWK PAYS STREAMERS WHEN YOU COPY</NotAdvice><span className="eqtag">18+</span></>}
        meta={<StageNote stage={2} live={false}>Live streams stay off until legal sign-off.</StageNote>} />
      <div className="pg-g g-84">
        <section className="monitor-off" aria-label="Program monitor">
          <div className="pgm">
            <div className="pgm-bar mono"><span>PGM</span><span>{up ? `${(p as { streams: unknown[] }).streams.length} rooms` : "no feed"}</span></div>
            <div className="pgm-screen">
              <Tally on={false} size="lg" />
              <b>Nobody&apos;s on air yet.</b>
              <p>When a stream starts it shows here with its Gang, its open calls, and a standing disclosure: streamers are paid when you copy.</p>
            </div>
            <div className="pgm-third" aria-hidden="true"><span className="mono">LOWER THIRD</span><span>calls ride here, from chain events</span></div>
          </div>
        </section>
        <Section n="A" title="Stream service">
          <div style={{ paddingTop: 14 }}>
            {probe.url === null || probe.isLoading ? <Skel w={280} h={44} />
              : !probe.url || p?.state === "off" ? <Offline what="Stream service not deployed">No stream service is configured for this site, so nobody can go live.</Offline>
              : p?.state === "down" ? <Offline what="Stream service unreachable">The stream service did not answer. Nothing is shown rather than a fake room. <button className="linkbtn" onClick={() => void probe.refetch()}>Retry</button></Offline>
              : p?.state === "unconfigured" ? <Offline what="Streams not configured">The stream service is running but has no video credentials yet ({p.message}). Going live stays off until it does.</Offline>
              : up ? <p className="note info" role="status">Stream service online · {(p as { streams: unknown[] }).streams.length} live {(p as { streams: unknown[] }).streams.length === 1 ? "room" : "rooms"}.</p>
              : null}
          </div>
        </Section>
      </div>
    </>
  );
}

export function LeaderboardView() {
  const q = useQuery({ queryKey: ["leaderboard", "7d"], queryFn: () => api<{ rows: unknown[]; contractsDeployed: boolean; formula: string }>("/v1/leaderboard?window=7d"), retry: 1 });
  return (
    <>
      <PageHead ch="06" kicker="Callers · 7 days" title="Board" sub="Ranked only from on-chain fills and closes at index prices, computed by the indexer. No self-reported PnL, no screenshots. Flagged sybil activity is excluded."
        right={<NotAdvice />} meta={<StageNote stage={2} live={!!q.data?.contractsDeployed} />} />
      <div className="pg-g g-84">
        <Section n="A" title="Standings" aside={<span className="mono">window 7d</span>}>
          <div className="tbl-wrap" tabIndex={0}><table className="tbl">
            <thead><tr><th>#</th><th>Caller</th><th className="r">Calls</th><th className="r">Copied volume</th><th className="r">Score</th></tr></thead>
            <tbody>{q.isLoading ? <tr><td colSpan={5}><Skel w="100%" h={14} /></td></tr> : null}</tbody>
          </table></div>
          {q.isError ? <Offline what="API offline">The board is computed by the API.</Offline>
            : !q.isLoading && (q.data?.rows ?? []).length === 0 ? <Empty title="No ranked callers yet" code="EMPTY BOARD">The board fills from real calls once the contracts are live. No row is ever back-filled.</Empty> : null}
        </Section>
        <Section n="B" title="Formula">
          {q.data?.formula ? <pre className="formula mono">{q.data.formula}</pre> : <p className="t-muted" style={{ paddingTop: 14 }}>{q.isLoading ? "Reading…" : "Formula unavailable while the API is offline."}</p>}
          <p className="muted-sm" style={{ marginTop: 14 }}>Full method: <Link className="xlink" href="/docs/leaderboard">how the board is computed</Link>.</p>
        </Section>
      </div>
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
      <button className="key key-ghost key-sm" onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} aria-label="Copy endpoint URL">{done ? "Copied" : "Copy"}</button>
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
      <div className="pg-g">
        <Section n="A" title="Connect an MCP client" aside={mcp ? <span className="eqtag">READ-ONLY</span> : undefined}>
          <div style={{ display: "grid", gap: 14, paddingTop: 14 }}>
            {mcp === null ? <Skel w="100%" h={40} /> : !mcp ? (
              <Offline what="Agent port not deployed">No MCP endpoint is configured for this site yet. When it is, its URL appears here.</Offline>
            ) : (
              <>
                <p className="muted-sm">One endpoint, Streamable HTTP transport.</p>
                <CopyField value={mcp} />
                <ol className="steps">
                  <li>Use an MCP client that supports the <b>Streamable HTTP</b> transport.</li>
                  <li>Add a remote MCP server with the URL above. No key is needed for read tools.</li>
                  <li>Ask it for a market or a quote, e.g. “quote a 5× long on BTC-USD with $100”.</li>
                </ol>
                <p className="muted-sm">Exact menu names differ between clients; check your client&apos;s documentation for where remote servers are added.</p>
              </>
            )}
            <div className="ports">
              <div><Lbl>Read tools · live</Lbl><ul>{READ_TOOLS.map((t) => <li key={t} className="mono">{t}</li>)}</ul></div>
              <div><Lbl>Write tools · off until deploy</Lbl><ul>{WRITE_TOOLS.map((t) => <li key={t} className="mono off">{t}</li>)}</ul></div>
            </div>
          </div>
        </Section>
        <Section n="B" title="Grant a session key" aside={<span className="eqtag eqtag-warn">NOT LIVE</span>}>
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
          <Empty title="No keys yet" code="NO KEYS">Your keys and their audit log will appear here.</Empty>
        </Section>
      </div>
    </>
  );
}
