"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { params, tokens as cfgTokens, type TokenEntry } from "@squawk/config";
import { api } from "@/lib/api";
import { explorerAddr } from "@/lib/runtime";
import { short } from "@/lib/format";
import { Icon } from "./Icon";
import { PageHead, Unaudited } from "./ui";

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
  return <span>Wallet: <span className="mono">{v.toLocaleString("en-US", { maximumFractionDigits: 6 })}</span> {t.symbol}</span>;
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
      <PageHead kicker="Spot" title="Swap from your account" sub="Swaps route through existing pools on Robinhood Chain. Prices are pool prices, not index prices. Squawk adds a fee and a receipt, nothing else." right={<Unaudited />} />
      <div className="trade-grid" style={{ gridTemplateColumns: "minmax(0, 464px) minmax(0, 1fr)" }}>
        <section aria-label="Swap" style={{ display: "grid", gap: 4 }}>
          <div className="tbox" style={{ borderRadius: "var(--r-box)", minHeight: 118 }}>
            <div className="lbl"><span>Sell</span></div>
            <div className="row">
              <input className="big" placeholder="0" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Amount to sell" />
              <button className="tokpill" onClick={() => setPicking("from")} style={{ background: "none", color: "var(--text)" }}><span className="coin">{from?.symbol.slice(0, 2)}</span>{from?.symbol ?? "Pick"}<Icon name="chevron" size={14} /></button>
            </div>
            <div className="lev-row" style={{ marginTop: 8, fontSize: 12.5 }}>{from ? <Balance t={from} /> : <span />}<span className="mono">{from?.vId}</span></div>
          </div>
          <div className="flipwrap"><button className="flip" onClick={() => { setFrom(to); setTo(from); }} aria-label="Flip tokens"><Icon name="spot" size={18} style={{ transform: "rotate(90deg)" }} /></button></div>
          <div className="tbox" style={{ borderRadius: "var(--r-box)", minHeight: 118, background: "var(--surface)" }}>
            <div className="lbl"><span>Buy</span></div>
            <div className="row">
              <div className="big" style={{ color: "#55555c" }} aria-label="Estimated output">—</div>
              <button className="tokpill" onClick={() => setPicking("to")} style={{ background: "var(--pink)", borderColor: "var(--pink)", color: "#fff" }}>{to?.symbol ?? "Select token"}<Icon name="chevron" size={14} /></button>
            </div>
            <div className="lev-row" style={{ marginTop: 8, fontSize: 12.5 }}><span>Quotes start with the router</span><span className="mono">{to?.vId}</span></div>
          </div>
          <label className="setrow" style={{ padding: "12px 4px", borderBottom: 0, minHeight: 0 }}>
            <span><b>Post to Gang</b><small>Your swap becomes a live call with a 3:00 window</small></span>
            <span className="switch"><input type="checkbox" disabled /><span /></span>
          </label>
          <button className="cta" disabled>Router not deployed yet</button>
          <ul className="kv-list" style={{ margin: "12px 4px 0" }}>
            <li><span>Route</span><em className="muted">Allow-listed pools only</em></li>
            <li><span>Squawk fee, external pool</span><em>{params.routerFeeBps.value} bps</em></li>
            <li><span>Squawk fee, Squawk pool</span><em>{params.hookFeeBps.value} bps (in-pool)</em></li>
            <li><span>Oracle guard</span><em>reverts past 150 bps from index</em></li>
            <li><span>Output goes to</span><em className="pink">your account, always</em></li>
          </ul>
        </section>

        <section className="panel-2" aria-label="Allow-listed tokens">
          <div className="panel-h"><h3>Allow-listed tokens</h3><span className="muted-sm">{api_.isError ? "from config (API offline)" : "from API"}</span></div>
          <div className="tbl-wrap" style={{ border: 0, background: "none" }}>
            <table className="tbl">
              <thead><tr><th>Token</th><th>Address</th><th>Check</th></tr></thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.address}>
                    <td><b style={{ color: "var(--text)" }}>{t.symbol}</b><br /><span className="muted-sm">{t.name}</span></td>
                    <td className="addr"><a href={explorerAddr(t.address)} target="_blank" rel="noopener noreferrer">{short(t.address, 8, 6)}</a></td>
                    <td><span className="okmark y">{t.vId} · {t.asOf}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-sm">Matched by address, never by name. Look-alike tokens are on a hard deny list; see <a className="xlink" href="/proof">Proof</a>.</p>
        </section>
      </div>

      {picking && (
        <div className="overlay" onClick={() => setPicking(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Select a token" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-h"><b>Select a token</b><button className="mini" onClick={() => setPicking(null)} aria-label="Close"><Icon name="close" size={14} /></button></div>
            <input className="input mono" autoFocus placeholder="Search a name or paste an address" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="list">
              {shown.map((t) => (
                <button key={t.address} className={`tokrow ${(picking === "from" ? from : to)?.address === t.address ? "on" : ""}`} onClick={() => pick(t)}>
                  <span className="coin" style={{ width: 38, height: 38 }}>{t.symbol.slice(0, 3)}</span>
                  <span>{t.symbol}<small>{t.name}</small></span>
                  <span className="badge badge-ok">{t.vId}</span>
                </button>
              ))}
              {!shown.length && <p className="muted-sm">No allow-listed token matches.</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
