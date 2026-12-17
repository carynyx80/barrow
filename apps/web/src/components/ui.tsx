import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@squawk/config";
import type { MarketState } from "@/lib/api";
import { Grille } from "./Mark";

export function Unaudited() {
  if (brand.audit.reportUrl) return null;
  return <span className="badge badge-warn" title="No third-party audit report yet"><i />Unaudited</span>;
}
export function NotAdvice({ children }: { children?: ReactNode }) {
  return <span className="badge badge-muted">{children ?? "Not advice"}</span>;
}
export function Synthetic() {
  return <span className="badge badge-pink">Synthetic — you do not own the stock</span>;
}
const stateLabel: Record<MarketState, string> = { OPEN: "Open", CLOSE_ONLY: "Close-only", HALTED: "Halted", GATED: "Gated" };
export function StatePill({ state, reason }: { state: MarketState; reason?: string | null }) {
  const cls = state === "OPEN" ? "ok" : state === "CLOSE_ONLY" ? "warn" : "bad";
  return <span className={`pill-state ${cls}`} title={reason ?? undefined}><i />{stateLabel[state]}{reason ? <em> · {reason}</em> : null}</span>;
}

export function Skel({ w = "100%", h = 14, r }: { w?: number | string; h?: number; r?: number }) {
  return <span className="skel" style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />;
}

export function Empty({ title, children, action, grille = true }: { title: string; children?: ReactNode; action?: ReactNode; grille?: boolean }) {
  return (
    <div className="empty">
      {grille && <Grille className="empty-grille" cols={14} rows={3} gap={12} lit={[19]} />}
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Offline({ what = "API offline", children }: { what?: string; children?: ReactNode }) {
  return (
    <div className="offline" role="status">
      <span className="off-dot" />
      <div><b>{what}</b>{children && <p>{children}</p>}</div>
    </div>
  );
}

export function PageHead({ kicker, title, sub, right }: { kicker?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="phead">
      <div className="phead-l">
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{title}</h1>
        {sub && <p className="phead-sub">{sub}</p>}
      </div>
      {right && <div className="phead-r">{right}</div>}
    </header>
  );
}

export function StageNote({ stage, live, children }: { stage: number; live: boolean; children?: ReactNode }) {
  if (live) return null;
  return (
    <div className="stagenote" role="note">
      <span className="stagenote-tag mono">Stage {stage} preview</span>
      <span>{children ?? "Not live yet. Contracts are not deployed, so nothing on this page can execute."}</span>
      <Link className="xlink" href="/docs/why">What ships when</Link>
    </div>
  );
}

export function Section({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`sect ${className ?? ""}`}>
      <div className="sect-h"><h2>{title}</h2>{aside && <div className="sect-aside">{aside}</div>}</div>
      {children}
    </section>
  );
}
