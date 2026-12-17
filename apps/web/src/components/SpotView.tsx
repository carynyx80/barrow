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

        <Section n="A" title="Allow-listed tokens" aside={<span className="mono">{api_.isError ? "from config · API offline" : "from API"}</span>}>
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
          <p className="muted-sm" style={{ marginTop: 12 }}>Matched by address, never by name. Look-alike tokens are on a hard deny list; see <a className="xlink" href="/proof">Proof</a>.</p>
        </Section>
      </div>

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
