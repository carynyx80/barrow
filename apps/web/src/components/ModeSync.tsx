"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { usePrefs } from "@/lib/prefs";
import { terminalRoute } from "@/lib/nav";

// Keeps <html data-mode> in sync (floor | terminal) and plays the glitch flash on a switch.
export function ModeSync() {
  const path = usePathname();
  const { mode } = usePrefs();
  const effective = terminalRoute(path) ? "terminal" : mode;
  const prev = useRef<string | null>(null);
  const [flash, setFlash] = useState<{ k: number; label: string } | null>(null);
  useEffect(() => {
    const html = document.documentElement;
    if (prev.current && prev.current !== effective) {
      setFlash({ k: Date.now(), label: effective === "terminal" ? "ENTERING TERMINAL MODE" : "BACK ON THE FLOOR" });
      setTimeout(() => { html.dataset.mode = effective; }, 120);
    } else html.dataset.mode = effective;
    prev.current = effective;
  }, [effective]);
  if (!flash) return null;
  return <div key={flash.k} className="enter go" aria-hidden="true" onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFlash(null); }}><span className="mono">{flash.label}</span></div>;
}
