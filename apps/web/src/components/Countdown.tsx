"use client";
import { useEffect, useRef, useState } from "react";
import { audio } from "@/lib/audio";

// Countdown ring for a call's copy window. Pink → warn in the last 30 s → bad in the last 10 s.
export function CountdownRing({ endsAt, total = 180, size = 64, idle = false, watch = false }: { endsAt?: number; total?: number; size?: number; idle?: boolean; watch?: boolean }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const last = useRef<number>(-1);
  useEffect(() => {
    if (idle || !endsAt) return;
    const t = setInterval(() => setNow(Date.now() / 1000), 250);
    return () => clearInterval(t);
  }, [idle, endsAt]);
  const left = idle || !endsAt ? total : Math.max(0, endsAt - now);
  const secs = Math.ceil(left);
  useEffect(() => {
    if (!watch || idle) return;
    if (secs <= 10 && secs > 0 && secs !== last.current) { last.current = secs; audio.play("tick"); }
  }, [secs, watch, idle]);
  const frac = Math.max(0, Math.min(1, left / total));
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const color = idle ? "var(--line-2)" : left <= 10 ? "var(--bad)" : left <= 30 ? "var(--warn)" : "var(--pink)";
  const mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, "0");
  return (
    <div className={`ring ${idle ? "idle" : ""} ${left === 0 && !idle ? "done" : ""}`} style={{ width: size, height: size }} role="timer" aria-label={idle ? "Copy window length" : `${mm} minutes ${ss} seconds left`}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="3" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dashoffset .25s linear, stroke .3s", filter: idle ? undefined : `drop-shadow(0 0 6px ${color})` }} />
      </svg>
      <span className="ring-t mono">{mm}:{ss}</span>
    </div>
  );
}
