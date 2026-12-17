"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { params, tokens as cfgTokens, type TokenEntry } from "@squawk/config";
import { api } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { short } from "@/lib/format";
import { v8, type PoolRef } from "@/lib/evidence";
import { Icon } from "./Icon";
import { Lbl, Spec, SpecSheet, StageTag } from "./hw";
import { PageHead, Section, Unaudited } from "./ui";

function useSpotTokens() {
  return useQuery({ queryKey: ["spot-tokens"], queryFn: () => api<{ tokens: TokenEntry[] }>("/v1/spot/tokens"), retry: 0 });
}

function Balance({ t }: { t: TokenEntry }) {
  const { address } = useAccount();
  const b = useReadContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, query: { enabled: !!address } });
  if (!address) return <span>Connect to see balance</span>;
  if (b.isLoading) return <span>Reading balance…</span>;
  if (b.isError || b.data === undefined) return <span>Balance unavailable</span>;
  const v = Number(formatUnits(b.data, t.decimals));
  return <span>Wallet {v.toLocaleString("en-US", { maximumFractionDigits: 6 })} {t.symbol}</span>;
}


const usdK = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}k`;
const feePct = (f: number) => `${(f / 10000).toFixed(f % 100 ? 3 : 2)}%`;
const sym = (s: string) => (s === "ETH(native)" ? "ETH" : s);

/** Deepest pool for a pair in the V8 snapshot, either direction. */
function bestPool(a?: string, b?: string): PoolRef | undefined {
  if (!a || !b) return undefined;
  return v8.pools.find((p) => { const [x, y] = p.pair.split("/").map(sym); return (x === a && y === b) || (x === b && y === a); });
}

/** Signal path: account to router to pool to account. The signal stops where nothing is deployed. */
function SignalPath({ from, to }: { from?: TokenEntry; to?: TokenEntry }) {
  const pool = bestPool(from?.symbol, to?.symbol);
  return (
    <figure className="sigpath" aria-label={`Route: your account, Squawk router (not deployed), ${pool ? `pool ${pool.pair}` : "no listed pool"}, your account`}>
      <div className="sp-node on"><i className="sp-jack" /><b>Your account</b><small className="mono">{from?.symbol ?? "—"} out</small></div>
      <span className="sp-cable on" aria-hidden="true" />
      <div className="sp-node sp-dead"><i className="sp-jack" /><b>Squawk router</b><small className="mono">NOT DEPLOYED</small></div>
      <span className="sp-cable" aria-hidden="true" />
      <div className="sp-node">
        <i className="sp-jack" /><b>{pool ? pool.pair.replace("ETH(native)", "ETH") : "No listed pool"}</b>
        <small className="mono">{pool ? `${feePct(pool.fee)} · ${usdK(pool.usd)} · ${pool.devBps > 0 ? "+" : ""}${pool.devBps} bps` : "none meets the listing rule"}</small>
      </div>
      <span className="sp-cable" aria-hidden="true" />
      <div className="sp-node"><i className="sp-jack" /><b>Your account</b><small className="mono">{to?.symbol ?? "—"} in</small></div>
      <figcaption className="mono">Signal stops at the router: it is not deployed, so no swap can route today.{pool ? " Pool readings are the V8 snapshot, not live." : ""}</figcaption>
    </figure>
  );
}

function JackRow({ label, list, sel, other, onPick }: { label: string; list: TokenEntry[]; sel?: TokenEntry; other?: TokenEntry; onPick(t: TokenEntry): void }) {
  return (
    <div className="jackrow" role="group" aria-label={`${label} token`}>
      <span className="lbl jackrow-l">{label}</span>
      <div className="jacks">
        {list.map((t) => (
          <button key={t.address} className={`jack ${sel?.address === t.address ? "on" : ""} ${other?.address === t.address ? "used" : ""}`} aria-pressed={sel?.address === t.address} onClick={() => onPick(t)} title={`${t.name} · ${t.vId}`}>
            <i aria-hidden="true" /><span>{t.symbol}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function SpotView() {
  const api_ = useSpotTokens();
  const list = (api_.data?.tokens?.length ? api_.data.tokens : cfgTokens).filter((t) => t.enabled);
  const [from, setFrom] = useState<TokenEntry | undefined>(list.find((t) => t.symbol === "USDG"));
  const [to, setTo] = useState<TokenEntry | undefined>(list.find((t) => t.symbol === "WETH"));
  const [amt, setAmt] = useState("");
  const [picking, setPicking] = useState<null | "from" | "to">(null);
  const [filter, setFilter] = useState("");

  const pick = (t: TokenEntry) => {
    if (picking === "from") { if (to?.address === t.address) setTo(from); setFrom(t); }
    else { if (from?.address === t.address) setFrom(to); setTo(t); }
    setPicking(null); setFilter("");
  };
  const shown = list.filter((t) => !filter || t.symbol.toLowerCase().includes(filter.toLowerCase()) || t.name.toLowerCase().includes(filter.toLowerCase()) || t.address.toLowerCase() === filter.toLowerCase());

  return (
    <>
      <PageHead ch="02" kicker="Spot" title="Swap" sub="Swaps route through existing pools on Robinhood Chain. Prices are pool prices, not index prices. Squawk adds a fee and a receipt, nothing else." right={<Unaudited />} />
      <div className="pg-g g-48">
        <section className="swap" aria-label="Swap ticket">
          <div className="ticket-h"><Lbl>Swap ticket</Lbl><span className="mono">ALLOW-LISTED POOLS ONLY</span></div>
          <div className="swap-leg">
            <div className="mfield-h"><label htmlFor="sell"><Lbl>Sell</Lbl></label><span className="mono">{from?.vId}</span></div>
            <div className="swap-row">
              <input id="sell" className="mfield-in" placeholder="0" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} autoComplete="off" />
              <button className="tokkey" onClick={() => setPicking("from")} aria-label={`Sell token: ${from?.symbol ?? "pick"}. Change`}>{from?.symbol ?? "Pick"}<Icon name="chevron" size={14} /></button>
            </div>
            <p className="swap-sub mono">{from ? <Balance t={from} /> : null}</p>
          </div>
          <div className="swap-flip"><button className="tkey" onClick={() => { setFrom(to); setTo(from); }} aria-label="Flip tokens"><Icon name="spot" size={16} style={{ transform: "rotate(90deg)" }} /></button></div>
          <div className="swap-leg">
            <div className="mfield-h"><Lbl>Buy</Lbl><span className="mono">{to?.vId}</span></div>
            <div className="swap-row">
              <span className="mfield-in swap-out" aria-label="Estimated output, not available">—</span>
              <button className="tokkey" onClick={() => setPicking("to")} aria-label={`Buy token: ${to?.symbol ?? "select"}. Change`}>{to?.symbol ?? "Select"}<Icon name="chevron" size={14} /></button>
            </div>
            <p className="swap-sub mono">Quotes start with the router</p>
          </div>
          <label className="toggle">
            <span><b>Post to Gang</b><small>Your swap becomes a live call with a 3:00 window</small></span>
            <span className="sw"><input type="checkbox" disabled /><span aria-hidden="true" /></span>
          </label>
          <StageTag stage={1}>The Squawk router is not deployed, so this ticket cannot submit.</StageTag>
          <button className="key key-label key-block" disabled>ROUTER NOT DEPLOYED</button>
          <SpecSheet>
            <Spec k="Route" v="allow-listed pools only" />
            <Spec k="Squawk fee, external pool" v={`${params.routerFeeBps.value} bps`} />
            <Spec k="Squawk fee, Squawk pool" v={`${params.hookFeeBps.value} bps in-pool`} />
            <Spec k="Oracle guard" v="reverts past 150 bps from index" />
            <Spec k="Output goes to" v="your account, always" />
          </SpecSheet>
        </section>

        <div className="patch">
          <Section n="A" title="Patch bay" aside={<span className="mono">{list.length} allow-listed jacks</span>}>
            <SignalPath from={from} to={to} />
            <JackRow label="Sell" list={list} sel={from} other={to} onPick={(t) => { if (to?.address === t.address) setTo(from); setFrom(t); }} />
            <JackRow label="Buy" list={list} sel={to} other={from} onPick={(t) => { if (from?.address === t.address) setFrom(to); setTo(t); }} />
            <p className="muted-sm patch-note">Jacks are matched by address, never by name. Look-alike tokens sit on a hard deny list; see <a className="xlink" href="/proof">Proof</a>.</p>
          </Section>
        </div>
      </div>

      <Section n="B" title="Reference pools" aside={<span className="mono">{v8.id} · block {v8.block.toLocaleString("en-US")} · snapshot, not live</span>}>
        <div className="tbl-wrap" tabIndex={0}>
          <table className="tbl pools">
            <caption className="sr-only">Deepest Uniswap v4 pools found in the V8 scan</caption>
            <thead><tr><th scope="col">#</th><th scope="col">Pair</th><th scope="col" className="r">Fee</th><th scope="col" className="r">Tick</th><th scope="col">In-range depth</th><th scope="col" className="r">Pool vs feed</th><th scope="col">Pool id</th></tr></thead>
            <tbody>
              {v8.pools.slice(0, 14).map((p, i) => {
                const max = v8.pools[0].usd;
                return (
                  <tr key={p.poolId} className={bestPool(from?.symbol, to?.symbol)?.poolId === p.poolId ? "hit" : ""}>
                    <td className="mono t-muted">{String(i + 1).padStart(2, "0")}</td>
                    <td><b>{p.pair.replace("ETH(native)", "ETH")}</b></td>
                    <td className="r mono">{feePct(p.fee)}</td>
                    <td className="r mono">{p.tickSpacing}</td>
                    <td><span className="depth"><i style={{ width: `${Math.max(2, ((Math.log10(p.usd) - 4) / (Math.log10(max) - 4)) * 100).toFixed(1)}%` }} /><span className="mono">{usdK(p.usd)}</span></span></td>
                    <td className={`r mono ${Math.abs(p.devBps) > 50 ? "t-warn" : ""}`}>{p.devBps > 0 ? "+" : ""}{p.devBps} bps</td>
                    <td className="mono t-muted">{short(p.poolId, 6, 4)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="src mono">Source: docs/verification.json {v8.id}, run {v8.ranAt.slice(0, 10)}. {v8.poolsScanned.toLocaleString("en-US")} pools scanned, {v8.poolsWithLiquidity} with liquidity, {v8.candidates} meet the listing rule: {v8.listingRule}. Top 14 shown; depth bar is log scale.</p>
      </Section>

      <Section n="C" title="Allow-listed tokens" aside={<span className="mono">{api_.isError ? "from config · API offline" : "from API"}</span>}>
        <div className="tbl-wrap" tabIndex={0}>
          <table className="tbl">
            <thead><tr><th>Token</th><th>Address</th><th>Check</th></tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.address}>
                  <td><b>{t.symbol}</b> <span className="t-muted">{t.name}</span></td>
                  <td className="addr"><a href={explorerAddr(t.address)} target="_blank" rel="noopener noreferrer">{short(t.address, 8, 6)}</a></td>
                  <td><span className="okmark y">{t.vId} · {t.asOf}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {picking && (
        <div className="picker" onClick={() => setPicking(null)}>
          <div className="picker-in" role="dialog" aria-modal="true" aria-label="Select a token" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-h"><Lbl>Select a token</Lbl><button className="tkey" onClick={() => setPicking(null)} aria-label="Close"><Icon name="close" size={14} /></button></div>
            <div style={{ padding: "12px 18px" }}><input className="input mono" autoFocus placeholder="Search a name or paste an address" aria-label="Search tokens" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
            <div className="picker-list">
              {shown.map((t) => (
                <button key={t.address} className={`tokrow ${(picking === "from" ? from : to)?.address === t.address ? "on" : ""}`} onClick={() => pick(t)}>
                  <b>{t.symbol}</b><span>{t.name}</span><span className="okmark y">{t.vId}</span>
                </button>
              ))}
              {!shown.length && <p className="muted-sm" style={{ padding: 18 }}>No allow-listed token matches.</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
