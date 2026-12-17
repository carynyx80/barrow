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
    <Link href="/docs/trust" className="eqtag eqtag-warn" title="Deposits are held in Squawk's company wallet. No third-party audit report yet.">
      CUSTODIAL{brand.audit.reportUrl ? "" : " · UNAUDITED"}
    </Link>
  );
}
export function NotAdvice({ children }: { children?: ReactNode }) {
  return <span className="eqtag">{children ?? "NOT ADVICE"}</span>;
}
export function Synthetic() {
  return <span className="eqtag eqtag-pink">SYNTHETIC · YOU DO NOT OWN THE STOCK</span>;
}
const stateLabel: Record<MarketState, string> = { OPEN: "OPEN", CLOSE_ONLY: "CLOSE-ONLY", HALTED: "HALTED", GATED: "GATED" };
export function StatePill({ state, reason }: { state: MarketState; reason?: string | null }) {
  const cls = state === "OPEN" ? "open" : state === "CLOSE_ONLY" ? "close" : "gated";
  return <span className={`stag stag-${cls}`} title={reason ?? undefined}>{stateLabel[state]}{reason ? <em> · {reason}</em> : null}</span>;
}

export function Skel({ w = "100%", h = 14 }: { w?: number | string; h?: number; r?: number }) {
  return <span className="skel" style={{ width: w, height: h }} aria-hidden="true" />;
}

/** Empty state written as a standby card: a label, a line in the floor's voice, one action. */
export function Empty({ title, children, action, code = "STANDBY" }: { title: string; children?: ReactNode; action?: ReactNode; grille?: boolean; code?: string }) {
  return (
    <div className="standby">
      <span className="standby-code mono">{code}</span>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Offline: a signal-loss strip, never a guess. */
export function Offline({ what = "API offline", children }: { what?: string; children?: ReactNode }) {
  return (
    <div className="nosig" role="status">
      <span className="nosig-tag mono">NO SIGNAL</span>
      <div><b>{what}</b>{children && <p>{children}</p>}</div>
    </div>
  );
}

/**
 * Page slate: channel number, title set in condensed Archivo, and a right-hand column for
 * the standfirst and equipment tags. Asymmetric on purpose.
 */
export function PageHead({ kicker, title, sub, right, ch, meta }: { kicker?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; ch?: string; meta?: ReactNode }) {
  return (
    <header className="phead">
      <div className="phead-l">
        <div className="phead-k">
          {ch && <span className="phead-ch mono">CH {ch}</span>}
          {kicker && <span className="lbl">{kicker}</span>}
        </div>
        <h1>{title}</h1>
      </div>
      <div className="phead-r">
        {sub && <p className="phead-sub">{sub}</p>}
        {(right || meta) && <div className="phead-tags">{right}{meta}</div>}
      </div>
    </header>
  );
}

/** Stage note as an inline equipment line. Place it next to the action it gates, not atop the page. */
export function StageNote({ stage, live, children }: { stage: number; live: boolean; children?: ReactNode }) {
  if (live) return null;
  return (
    <p className="stageln" role="note">
      <span className="stageln-tag">S{stage} PREVIEW</span>
      <span>{children ?? "Not live yet."}</span>
      <Link className="xlink" href="/docs/why">What ships when</Link>
    </p>
  );
}

/** A ruled section: a hairline across the top, label left, aside right. */
export function Section({ title, aside, children, className, n }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; n?: string }) {
  return (
    <section className={`sect ${className ?? ""}`}>
      <div className="sect-h">
        <h2>{n && <span className="sect-n mono">{n}</span>}{title}</h2>
        {aside && <div className="sect-aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}
