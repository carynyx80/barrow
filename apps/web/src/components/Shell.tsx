"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { brand } from "@squawk/config";
import { usePrefs } from "@/lib/prefs";
import { useWs } from "@/lib/ws";
import { useHealth } from "@/lib/data";
import { channels, isActive } from "@/lib/nav";
import { fmtInt } from "@/lib/format";
import { usdg, useAccountData } from "@/lib/account";
import { Icon } from "./Icon";
import { Ticker } from "./Ticker";
import { ConnectPill, NetworkBadge } from "./Connect";
import { VoiceBar } from "./VoiceBar";
import { Dateline } from "./hw";
import { Custodial, NotAdvice } from "./ui";

const typing = (t: EventTarget | null) => {
  const h = t as HTMLElement | null;
  if (!h || !h.tagName) return false;
  return h.tagName === "INPUT" || h.tagName === "TEXTAREA" || h.tagName === "SELECT" || h.isContentEditable;
};

/** Realtime link status, in words. */
export function Wire() {
  const { status } = useWs();
  const on = status === "open";
  const txt = on ? "Wire open" : status === "off" ? "Wire offline" : "Wire reconnecting";
  return <span className={`wire ${on ? "on" : ""}`} title={on ? "Realtime link to the floor is open" : txt}><i aria-hidden="true" />{txt}</span>;
}

const GH_PATH = "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z";
const X_PATH = "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z";
export function GitHubIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d={GH_PATH} /></svg>;
}
export function XIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d={X_PATH} /></svg>;
}
/** GitHub and X links as icon buttons. */
function Socials({ className }: { className?: string }) {
  return (
    <div className={`socials ${className ?? ""}`}>
      {brand.socials.x && <a className="social" href={brand.socials.x} target="_blank" rel="noopener noreferrer" aria-label={`Barrow on X, ${brand.socials.xHandle} (opens in a new tab)`} title={`${brand.socials.xHandle} on X`}><XIcon size={16} /></a>}
      {brand.socials.github && <a className="social" href={brand.socials.github} target="_blank" rel="noopener noreferrer" aria-label="Barrow on GitHub (opens in a new tab)" title="Barrow on GitHub"><GitHubIcon size={17} /></a>}
    </div>
  );
}

function SoundKey({ withLabel }: { withLabel?: boolean }) {
  const { muted, setMuted } = usePrefs();
  return (
    <button className={`iconbtn ${withLabel ? "iconbtn-l" : ""}`} onClick={() => setMuted(!muted)} aria-pressed={!muted} aria-label={muted ? "Sound off. Turn on" : "Sound on. Mute"} title={muted ? "Sound off" : "Sound on"}>
      <Icon name={muted ? "soundOff" : "soundOn"} size={17} />{withLabel && <span>{muted ? "Sound off" : "Sound on"}</span>}
    </button>
  );
}

function Block() {
  const h = useHealth();
  const b = h.data?.block;
  return <span className="mast-blk" title="Latest Robinhood Chain block">Robinhood Chain · block <span className="mono">{b ? fmtInt(b) : h.isError ? "offline" : "…"}</span></span>;
}

/** Free USDG once signed in. Links to the account desk. */
function TopBalance() {
  const a = useAccountData();
  if (!a.signedIn) return null;
  return (
    <Link href="/portfolio" className="topbal" title="Your Barrow balance. Open the account desk">
      <span className="lbl">Balance</span>
      <b className="mono">{a.data ? usdg(a.data.balance) : a.isError ? "offline" : "…"}</b>
      <span className="topbal-u">USDG</span>
    </Link>
  );
}

function Nav({ onNav, big }: { onNav?: () => void; big?: boolean }) {
  const path = usePathname();
  return (
    <ul className={big ? "menu-nav" : "mast-nav"}>
      {channels.map((c) => {
        const on = isActive(path, c.href);
        return (
          <li key={c.n}>
            <Link href={c.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={onNav}>
              {big && <span className="menu-n mono">{c.n}</span>}
              {c.label}
              <span className="sr-only">, key {c.key}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The one action that matters on the page, pinned to the bottom of small screens. */
function BottomAction() {
  const path = usePathname();
  if (path.startsWith("/gangs/") && path !== "/gangs/new") return null;
  const a = path.startsWith("/trade/") ? { href: "#ticket", label: "Go to the order form" }
    : path === "/spot" ? { href: "#spot-ticket", label: "Go to the spot ticket" }
    : path === "/portfolio" ? { href: "#deposit", label: "Deposit USDG" }
    : path === "/gangs" ? { href: "/gangs/new", label: "Open a room" }
    : { href: "/trade/BTC-USD", label: "Open a ticket" };
  return (
    <nav className="bottombar" aria-label="Main action">
      <VoiceBar variant="fab" />
      {a.href.startsWith("#") ? <a className="bottombar-a" href={a.href}>{a.label}</a> : <Link className="bottombar-a" href={a.href}>{a.label}</Link>}
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const path = usePathname();
  const router = useRouter();
  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const c = channels.find((x) => x.key === e.key);
      if (c) { e.preventDefault(); router.push(c.href); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [router]);
  useEffect(() => { document.body.style.overflow = menu ? "hidden" : ""; }, [menu]);

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <header className="mast">
        <div className="mast-top">
          <div className="wrap mast-top-in">
            <Dateline />
            <Block />
            <Wire />
            <div className="mast-voice"><VoiceBar /></div>
            <SoundKey />
          </div>
        </div>
        <div className="wrap mast-main">
          <Link className="wordmark" href="/" aria-label={`${brand.name}, the floor`}><img className="brandmark" src="/brand/mark-128.png" alt="" width={36} height={36} />Barrow</Link>
          <nav className="mast-navwrap" aria-label="Sections"><Nav /></nav>
          <div className="mast-acct">
            <Socials className="socials-mast" />
            <TopBalance />
            <ConnectPill />
            <button className="menubtn" onClick={() => setMenu(true)} aria-haspopup="dialog" aria-expanded={menu}>Menu</button>
          </div>
        </div>
        <Ticker />
      </header>
      <main id="main" className="main">{children}</main>
      <Footer />
      <BottomAction />

      {menu && (
        <div className="menu" role="dialog" aria-modal="true" aria-label="Sections">
          <div className="menu-h">
            <Link className="wordmark" href="/" onClick={() => setMenu(false)}><img className="brandmark" src="/brand/mark-128.png" alt="" width={36} height={36} />Barrow</Link>
            <button className="menubtn" onClick={() => setMenu(false)} autoFocus>Close</button>
          </div>
          <nav aria-label="All sections"><Nav big onNav={() => setMenu(false)} /></nav>
          <ul className="menu-sub">
            <li><Link href="/portfolio" onClick={() => setMenu(false)}>Portfolio · deposit &amp; withdraw</Link></li>
            <li><Link href="/guide" onClick={() => setMenu(false)}>How to use</Link></li>
            <li><Link href="/settings" onClick={() => setMenu(false)}>Settings</Link></li>
          </ul>
          <div className="menu-f">
            <div className="menu-voice"><VoiceBar /></div>
            <div className="menu-row"><NetworkBadge /><SoundKey withLabel /><Wire /></div>
            <Socials className="socials-menu" />
          </div>
        </div>
      )}
    </div>
  );
}

export function Footer() {
  return (
    <footer className="colophon">
      <div className="wrap colo-g">
        <div className="colo-brand">
          <span className="wordmark wordmark-sm"><img className="brandmark" src="/brand/mark-128.png" alt="" width={36} height={36} />Barrow</span>
          <p className="colo-tag">{brand.tagline}</p>
          <p className="colo-legal">{brand.legal.notAffiliated}</p>
        </div>
        <div>
          <h2 className="lbl">Disclosures</h2>
          <p className="colo-tags"><Custodial /><NotAdvice /></p>
          <p className="colo-fine">Deposits are held in Barrow&apos;s company wallet. Barrow never DMs you and will never ask for a seed phrase.</p>
        </div>
        <div>
          <h2 className="lbl">Read</h2>
          <ul>
            <li><Link href="/guide">How to use</Link></li>
            <li><Link href={brand.legal.riskUrl}>Risk</Link></li>
            <li><Link href={brand.legal.termsUrl}>Terms</Link></li>
            <li><Link href="/docs/privacy">Privacy</Link></li>
            <li><Link href="/docs/trust">Trust model</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="lbl">Check</h2>
          <ul>
            <li><Link href="/proof">Proof of reserves</Link></li>
            <li><Link href="/vault">House book</Link></li>
            {brand.socials.x && (
              <li><a href={brand.socials.x} target="_blank" rel="noopener noreferrer" className="colo-gh" aria-label={`Barrow on X, ${brand.socials.xHandle} (opens in a new tab)`}><XIcon size={12} />{brand.socials.xHandle}</a></li>
            )}
            {brand.socials.github && (
              <li><a href={brand.socials.github} target="_blank" rel="noopener noreferrer" className="colo-gh" aria-label="Barrow on GitHub (opens in a new tab)"><GitHubIcon size={13} />GitHub</a></li>
            )}
          </ul>
        </div>
      </div>
    </footer>
  );
}
