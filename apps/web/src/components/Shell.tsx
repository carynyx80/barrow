"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { brand } from "@squawk/config";
import { usePrefs } from "@/lib/prefs";
import { useWs } from "@/lib/ws";
import { runtime } from "@/lib/runtime";
import { isActive, navItems, tabItems, terminalRoute } from "@/lib/nav";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import { Ticker } from "./Ticker";
import { ConnectPill, NetworkBadge } from "./Connect";
import { VoiceBar } from "./VoiceBar";
import { Unaudited } from "./ui";

function useStage() {
  const [s, setS] = useState(1);
  useEffect(() => setS(runtime().stage), []);
  return s;
}

export function OnAir() {
  const { status } = useWs();
  const on = status === "open";
  return (
    <span className={`onair ${on ? "on" : ""}`} title={on ? "Connected to the floor" : status === "off" ? "Realtime not configured" : "Reconnecting to the floor"}>
      <i />{on ? "ON AIR" : "OFF AIR"}
    </span>
  );
}

function SoundToggle() {
  const { muted, setMuted } = usePrefs();
  return (
    <button className="iconbtn" onClick={() => setMuted(!muted)} aria-pressed={!muted} aria-label={muted ? "Sound off. Turn on" : "Sound on. Mute"} title={muted ? "Sound off" : "Sound on"}>
      <Icon name={muted ? "soundOff" : "soundOn"} size={19} />
    </button>
  );
}

function ModeSeg() {
  const { mode, setMode } = usePrefs();
  const path = usePathname();
  const forced = terminalRoute(path);
  const eff = forced ? "terminal" : mode;
  return (
    <div className="seg hide-md" role="group" aria-label="Look">
      <button className={eff === "floor" ? "on" : ""} onClick={() => setMode("floor")} disabled={forced} title={forced ? "Proof and docs always use the terminal look" : "Floor look"}>Floor</button>
      <button className={eff === "terminal" ? "on" : ""} onClick={() => setMode("terminal")} title="Terminal look">Terminal</button>
    </div>
  );
}

function SideNav({ onNav, rail }: { onNav?: () => void; rail: boolean }) {
  const path = usePathname();
  const stage = useStage();
  return (
    <nav className="side-nav" aria-label="Main">
      {navItems.map((n) => {
        const on = isActive(path, n.href);
        return (
          <Link key={n.href} href={n.href} className={`side-link ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={onNav} data-tip={rail ? n.label : undefined}>
            <Icon name={n.icon} size={20} />
            <span className="side-label">{n.label}</span>
            {n.stage > stage && <span className="side-tag mono">S{n.stage}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function SideFoot() {
  return (
    <div className="side-foot">
      <div className="side-foot-h"><span className="tally-dot dim" />On the floor now</div>
      <p>Nobody&apos;s on air yet.</p>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { collapsed, setCollapsed } = usePrefs();
  const [drawer, setDrawer] = useState(false);
  const path = usePathname();
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "[" && tag !== "INPUT" && tag !== "TEXTAREA" && !e.metaKey && !e.ctrlKey) setCollapsed(!collapsed);
      if (e.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [collapsed, setCollapsed]);
  useEffect(() => { document.body.style.overflow = drawer ? "hidden" : ""; }, [drawer]);

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <header className="nav">
        <div className="nav-l">
          <button className="iconbtn hide-lg" onClick={() => setDrawer(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <button className="iconbtn show-lg" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar ([)" : "Collapse sidebar ([)"} title="Toggle sidebar  [">
            <Icon name="rail" />
          </button>
          <Link className="brand" href="/" aria-label="Squawk floor">
            <Mark size={26} />
            <span>{brand.name}</span>
          </Link>
          <OnAir />
        </div>
        <div className="nav-c hide-sm"><VoiceBar /></div>
        <div className="nav-r">
          <span className="hide-md"><NetworkBadge /></span>
          <SoundToggle />
          <ModeSeg />
          <ConnectPill />
        </div>
      </header>
      <Ticker />
      <div className="frame">
        <aside className="side" aria-label="Sidebar">
          <SideNav rail={collapsed} />
          <SideFoot />
        </aside>
        <div className="col">
          <main id="main" className="main">{children}</main>
          <Footer />
        </div>
      </div>

      <div className={`drawer ${drawer ? "open" : ""}`} aria-hidden={!drawer}>
        <div className="drawer-scrim" onClick={() => setDrawer(false)} />
        <div className="drawer-panel" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="drawer-h">
            <Link className="brand" href="/"><Mark size={24} /><span>{brand.name}</span></Link>
            <button className="iconbtn" onClick={() => setDrawer(false)} aria-label="Close menu"><Icon name="close" /></button>
          </div>
          <div className="drawer-net"><NetworkBadge /></div>
          <SideNav rail={false} onNav={() => setDrawer(false)} />
          <SideFoot />
        </div>
      </div>

      <nav className="tabs" aria-label="Tabs">
        {tabItems.map((t) => {
          const on = isActive(path, t.href);
          return (
            <Link key={t.href} href={t.href} className={`tab ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
              <Icon name={t.icon} size={22} /><span>{t.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="show-sm-only"><VoiceBar variant="fab" /></div>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="foot-row">
        <Unaudited />
        <span className="badge badge-muted">Not advice</span>
        <span className="foot-legal">{brand.legal.notAffiliated}</span>
      </div>
      <div className="foot-row foot-links">
        <Link href={brand.legal.riskUrl}>Risk</Link>
        <Link href={brand.legal.termsUrl}>Terms</Link>
        <Link href="/docs/privacy">Privacy</Link>
        <Link href="/docs/trust">Trust model</Link>
        <Link href="/proof">Proof</Link>
        <span className="foot-fine">Squawk never DMs you. Nobody from Squawk will ask for a seed phrase.</span>
      </div>
    </footer>
  );
}
