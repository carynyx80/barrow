"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { brand } from "@squawk/config";
import { usePrefs } from "@/lib/prefs";
import { useWs } from "@/lib/ws";
import { useHealth } from "@/lib/data";
import { channels, isActive, transport } from "@/lib/nav";
import { fmtInt } from "@/lib/format";
import { usdg, useAccountData } from "@/lib/account";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import { Ticker } from "./Ticker";
import { ConnectPill, NetworkBadge } from "./Connect";
import { VoiceBar } from "./VoiceBar";
import { Tally, Timecode, useStage } from "./hw";

const typing = (t: EventTarget | null) => {
  const h = t as HTMLElement | null;
  if (!h || !h.tagName) return false;
  return h.tagName === "INPUT" || h.tagName === "TEXTAREA" || h.tagName === "SELECT" || h.isContentEditable;
};

export function OnAir({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const { status } = useWs();
  const on = status === "open";
  return (
    <span title={on ? "Realtime link to the floor is open" : status === "off" ? "Realtime not configured" : "Reconnecting to the floor"}>
      <Tally on={on} size={size} />
    </span>
  );
}

function SoundKey() {
  const { muted, setMuted } = usePrefs();
  return (
    <button className="tkey" onClick={() => setMuted(!muted)} aria-pressed={!muted} aria-label={muted ? "Sound off. Turn on" : "Sound on. Mute"} title={muted ? "Sound off" : "Sound on"}>
      <Icon name={muted ? "soundOff" : "soundOn"} size={17} />
    </button>
  );
}

function Block() {
  const h = useHealth();
  const b = h.data?.block;
  return (
    <span className="top-meta hide-md" title="Latest Robinhood Chain block seen by the API">
      <span className="lbl">BLK</span>
      <span className="mono">{b ? fmtInt(b) : h.isError ? "offline" : "—"}</span>
    </span>
  );
}

/** Balance strip: free USDG and held, once signed in. Links to the account desk. */
function TopBalance() {
  const a = useAccountData();
  if (!a.signedIn) return null;
  return (
    <Link href="/portfolio" className="topbal" title="Your Squawk balance. Open the account desk">
      <span className="topbal-c"><span className="lbl">USDG</span><b className="mono">{a.data ? usdg(a.data.balance) : a.isError ? "—" : "…"}</b></span>
      <span className="topbal-c topbal-h hide-sm"><span className="lbl">Held</span><span className="mono">{a.data ? usdg(a.data.held) : "…"}</span></span>
    </Link>
  );
}

function Rack({ onNav, compact }: { onNav?: () => void; compact?: boolean }) {
  const path = usePathname();
  const stage = useStage();
  return (
    <nav className="rack-nav" aria-label="Channels">
      <ol>
        {channels.map((c) => {
          const on = isActive(path, c.href);
          return (
            <li key={c.n}>
              <Link href={c.href} className={`ch ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={onNav} title={compact ? `${c.label} (${c.key})` : undefined}>
                <span className="ch-n mono">{c.n}</span>
                <span className="ch-l">{c.label}</span>
                {c.stage > stage && <span className="ch-s mono" title={`Stage ${c.stage} preview`}>S{c.stage}</span>}
                <span className="sr-only">{c.stage > stage ? `, stage ${c.stage} preview` : ""}, key {c.key}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { collapsed, setCollapsed } = usePrefs();
  const [sheet, setSheet] = useState(false);
  const path = usePathname();
  const router = useRouter();
  useEffect(() => setSheet(false), [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheet(false);
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key === "[") { setCollapsed(!collapsed); return; }
      const c = channels.find((x) => x.key === e.key);
      if (c && !document.querySelector(".intro")) { e.preventDefault(); router.push(c.href); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [collapsed, setCollapsed, router]);
  useEffect(() => { document.body.style.overflow = sheet ? "hidden" : ""; }, [sheet]);

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <Link className="brand" href="/" aria-label="Squawk, channel 01 floor">
          <Mark size={22} />
          <span className="brand-w">{brand.name}</span>
        </Link>
        <span className="top-sep" aria-hidden="true" />
        <OnAir />
        <span className="top-meta hide-sm"><span className="lbl">TC</span><Timecode /></span>
        <Block />
        <div className="top-c hide-sm"><VoiceBar /></div>
        <div className="top-r">
          <span className="hide-md"><NetworkBadge /></span>
          <TopBalance />
          <SoundKey />
          <ConnectPill />
        </div>
      </header>
      <Ticker />
      <div className="frame">
        <aside className="rack" aria-label="Channel rack">
          <Rack compact={collapsed} />
          <div className="rack-foot">
            <Link href="/settings" className={`ch ch-set ${isActive(path, "/settings") ? "on" : ""}`} aria-current={isActive(path, "/settings") ? "page" : undefined}>
              <span className="ch-n mono">—</span><span className="ch-l">Setup</span>
            </Link>
            <button className="rack-fold" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} title="Fold rack  [">
              <span className="mono" aria-hidden="true">{collapsed ? "»" : "«"}</span><span className="rack-fold-t">Fold <kbd>[</kbd></span><span className="sr-only">{collapsed ? "Unfold" : "Fold"} channel rack</span>
            </button>
            <p className="rack-hint mono">KEYS 1–0 TUNE</p>
          </div>
        </aside>
        <div className="col">
          <main id="main" className="main">{children}</main>
          <Footer />
        </div>
      </div>

      <nav className="transport" aria-label="Transport">
        {channels.filter((c) => transport.includes(c.n)).map((c, i) => {
          const on = isActive(path, c.href);
          return (
            <Fragment key={c.n}>
              {i === 2 && <div className="tp tp-mic"><VoiceBar variant="fab" /></div>}
              <Link href={c.href} className={`tp ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
                <span className="mono">{c.n}</span><b>{c.label}</b>
              </Link>
            </Fragment>
          );
        })}
        <button className={`tp ${sheet ? "on" : ""}`} onClick={() => setSheet(true)} aria-haspopup="dialog" aria-expanded={sheet}>
          <span className="mono">··</span><b>All</b>
        </button>
      </nav>

      <div className={`sheet-wrap ${sheet ? "open" : ""}`} aria-hidden={!sheet} inert={!sheet}>
        <div className="sheet-scrim" onClick={() => setSheet(false)} />
        <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="All channels">
          <div className="sheet-h">
            <span className="lbl">Channel rack</span>
            <button className="tkey" onClick={() => setSheet(false)} aria-label="Close"><Icon name="close" size={16} /></button>
          </div>
          <Rack onNav={() => setSheet(false)} />
          <div className="sheet-f">
            <Link href="/portfolio" className="ch" onClick={() => setSheet(false)}><span className="ch-n mono">ME</span><span className="ch-l">Portfolio</span></Link>
            <Link href="/settings" className="ch" onClick={() => setSheet(false)}><span className="ch-n mono">—</span><span className="ch-l">Setup</span></Link>
            <Link href="/admin" className="ch" onClick={() => setSheet(false)}><span className="ch-n mono">AD</span><span className="ch-l">Desk admin</span></Link>
            <NetworkBadge />
          </div>
        </div>
      </div>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="slate">
      <div className="slate-row">
        <span className="slate-tags">
          <Link href="/docs/trust" className="eqtag eqtag-warn">CUSTODIAL · UNAUDITED</Link>
          <span className="eqtag">NOT ADVICE</span>
        </span>
        <span className="slate-legal">{brand.legal.notAffiliated}</span>
      </div>
      <div className="slate-row slate-links">
        <Link href={brand.legal.riskUrl}>Risk</Link>
        <Link href={brand.legal.termsUrl}>Terms</Link>
        <Link href="/docs/privacy">Privacy</Link>
        <Link href="/docs/trust">Trust model</Link>
        <Link href="/proof">Proof of reserves</Link>
        <Link href="/admin">Desk admin</Link>
        {brand.socials.github && (
          <a href={brand.socials.github} target="_blank" rel="noopener noreferrer" className="slate-gh" aria-label="Squawk on GitHub (opens in a new tab)">
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
            GitHub
          </a>
        )}
        <span className="slate-fine">Deposits are held in Squawk&apos;s company wallet. Squawk never DMs you and will never ask for a seed phrase.</span>
      </div>
    </footer>
  );
}
