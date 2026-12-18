import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@squawk/config";
import type { MarketState } from "@/lib/api";

export function Unaudited() {
  return <Custodial />;
}
/** Squawk holds deposits in its company wallet. Said on every money page. */
export function Custodial() {
  return (
    <Link href="/docs/trust" className="tag tag-warn" title="Deposits are held in Squawk's company wallet. No third-party audit report yet.">
      Custodial{brand.audit.reportUrl ? "" : " · Unaudited"}
    </Link>
  );
}
export function NotAdvice({ children }: { children?: ReactNode }) {
  return <span className="tag">{children ?? "Not advice"}</span>;
}
export function Synthetic() {
  return <span className="tag tag-brand">Synthetic · you do not own the stock</span>;
}
const stateLabel: Record<MarketState, string> = { OPEN: "Open", CLOSE_ONLY: "Close-only", HALTED: "Halted", GATED: "Gated" };
export function StatePill({ state, reason }: { state: MarketState; reason?: string | null }) {
  const cls = state === "OPEN" ? "open" : state === "CLOSE_ONLY" ? "close" : "gated";
  return <span className={`stag stag-${cls}`} title={reason ?? undefined}>{stateLabel[state]}{reason ? <em> · {reason}</em> : null}</span>;
}

export function Skel({ w = "100%", h = 14 }: { w?: number | string; h?: number; r?: number }) {
  return <span className="skel" style={{ width: w, height: h }} aria-hidden="true" />;
}

/** An empty state: a small-caps label, one plain sentence, one action. No placeholder numbers. */
export function Empty({ title, children, action, code = "Nothing yet" }: { title: string; children?: ReactNode; action?: ReactNode; code?: string }) {
  return (
    <div className="empty">
      <span className="lbl">{code}</span>
      <p className="empty-t">{title}</p>
      {children && <p className="empty-p">{children}</p>}
      {action}
    </div>
  );
}

/** Offline: say it plainly, never guess a number. */
export function Offline({ what = "API offline", children }: { what?: string; children?: ReactNode }) {
  return (
    <div className="offline" role="status">
      <span className="lbl">No connection</span>
      <div><b>{what}</b>{children && <p>{children}</p>}</div>
    </div>
  );
}

/**
 * Page head, set like a section front: a kicker, a large serif title, and a standfirst in the
 * right-hand column behind a rule.
 */
export function PageHead({ kicker, title, sub, right, ch, meta }: { kicker?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; ch?: string; meta?: ReactNode }) {
  return (
    <header className="head">
      <div className="head-l">
        <p className="head-k">
          {ch && /^\d/.test(ch) && <span className="head-ch">Section {ch}</span>}
          {kicker && <span className="kicker">{kicker}</span>}
        </p>
        <h1 className="head-t">{title}</h1>
      </div>
      {(sub || right || meta) && (
        <div className="head-r">
          {sub && <p className="head-sub">{sub}</p>}
          {(right || meta) && <div className="head-tags">{right}{meta}</div>}
        </div>
      )}
    </header>
  );
}

/** Stage note, inline next to the action it gates. */
export function StageNote({ stage, live, children }: { stage: number; live: boolean; children?: ReactNode }) {
  if (live) return null;
  return (
    <p className="stageln" role="note">
      <span className="tag">Stage {stage} · preview</span>
      <span>{children ?? "Not live yet."}</span>
      <Link className="xlink" href="/docs/why">What ships when</Link>
    </p>
  );
}

/** A section with a heavy rule on top, a numbered serif heading and an aside on the right. */
export function Section({ title, aside, children, className, n, id }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; n?: string; id?: string }) {
  return (
    <section className={`sect ${className ?? ""}`} aria-labelledby={id}>
      <div className="sect-h">
        <h2 id={id}>{n && <span className="sect-n">{n}</span>}{title}</h2>
        {aside && <div className="sect-aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}
