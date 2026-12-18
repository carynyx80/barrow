"use client";
import Link from "next/link";
import { markets as cfgMarkets } from "@squawk/config";
import { useMarkets } from "@/lib/data";
import { fmtPrice } from "@/lib/format";
import { Change, Tick } from "./hw";

// The quotes line under the masthead: every market's live index and 24 h move, static, no scrolling tape.
// If the API is unreachable it carries market names only, never a number.
export function Ticker() {
  const { data, isError, isLoading } = useMarkets();
  const rows = data?.markets?.length
    ? data.markets.map((m) => ({ id: m.id, base: m.base, index: m.index, ch: m.change24h, state: m.state as string | null }))
    : cfgMarkets.map((m) => ({ id: m.id, base: m.base, index: null as string | null, ch: null as string | null, state: m.launch === "gated" ? "GATED" : null }));
  return (
    <section className="quotes" aria-label="Index prices">
      <div className="wrap quotes-in">
        <span className="quotes-k lbl">{isError ? "API offline" : isLoading ? "Reading" : "Index"}</span>
        <ul className="quotes-l">
          {rows.map((r) => {
            const ch = r.ch === null ? null : Number(r.ch);
            return (
              <li key={r.id}>
                <Link href={`/trade/${r.id}`}>
                  <b>{r.base}</b>
                  {r.index ? <Tick value={fmtPrice(r.index)} className="mono" /> : <span className="mono t-muted">{r.state === "GATED" ? "gated" : "—"}</span>}
                  {r.index && ch !== null && Number.isFinite(ch) ? <Change pct={ch} /> : null}
                  {r.state === "CLOSE_ONLY" ? <span className="quotes-co">close-only</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
