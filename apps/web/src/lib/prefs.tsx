"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { brand } from "@squawk/config";
import { audio } from "./audio";

export type MotionPref = "system" | "reduced" | "full";
export type ViewMode = "floor" | "terminal";
interface Prefs {
  muted: boolean; setMuted(m: boolean): void;
  startMuted: boolean; setStartMuted(m: boolean): void;
  chatSounds: boolean; setChatSounds(v: boolean): void;
  callSounds: boolean; setCallSounds(v: boolean): void;
  motion: MotionPref; setMotion(m: MotionPref): void; reduced: boolean;
  collapsed: boolean; setCollapsed(c: boolean): void;
  mode: ViewMode; setMode(m: ViewMode): void;
}
const Ctx = createContext<Prefs | null>(null);

function useLS<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(init);
  useEffect(() => {
    try { const raw = localStorage.getItem(key); if (raw !== null) setV(JSON.parse(raw) as T); } catch { /* unreadable value */ }
  }, [key]);
  const set = useCallback((nv: T) => { setV(nv); try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* storage full */ } }, [key]);
  return [v, set];
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [muted, setMutedState] = useState(false);
  const [startMuted, setStartMuted] = useLS("sq_start_muted", brand.audio.startMuted as boolean);
  const [chatSounds, setChatSounds] = useLS("sq_chat_sounds", true);
  const [callSounds, setCallSounds] = useLS("sq_call_sounds", true);
  const [motion, setMotion] = useLS<MotionPref>("sq_motion", "system");
  const [collapsed, setCollapsedState] = useState(false);
  const [mode, setMode] = useLS<ViewMode>("sq_mode", "floor");
  const [sysReduced, setSysReduced] = useState(false);

  useEffect(() => {
    let sm: boolean = brand.audio.startMuted;
    try { const r = localStorage.getItem("sq_start_muted"); if (r !== null) sm = JSON.parse(r); } catch { /* ignore */ }
    audio.init(brand.audio.masterGain, sm);
    setMutedState(audio.muted);
    const un = audio.subscribe(() => setMutedState(audio.muted));
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setSysReduced(mq.matches);
    const on = () => setSysReduced(mq.matches);
    mq.addEventListener("change", on);
    setCollapsedState(document.documentElement.dataset.rail === "1");
    return () => { un(); mq.removeEventListener("change", on); };
  }, []);

  const reduced = motion === "reduced" || (motion === "system" && sysReduced);
  useEffect(() => { document.documentElement.dataset.motion = reduced ? "reduced" : "full"; }, [reduced]);

  const setCollapsed = useCallback((c: boolean) => {
    setCollapsedState(c);
    document.documentElement.dataset.rail = c ? "1" : "0";
    try { localStorage.setItem("sq_rail", c ? "1" : "0"); } catch { /* ignore */ }
  }, []);

  const value = useMemo<Prefs>(() => ({
    muted, setMuted: (m) => audio.setMuted(m), startMuted, setStartMuted, chatSounds, setChatSounds, callSounds, setCallSounds,
    motion, setMotion, reduced, collapsed, setCollapsed, mode, setMode,
  }), [muted, startMuted, setStartMuted, chatSounds, setChatSounds, callSounds, setCallSounds, motion, setMotion, reduced, collapsed, setCollapsed, mode, setMode]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs() {
  const c = useContext(Ctx);
  if (!c) throw new Error("PrefsProvider missing");
  return c;
}
