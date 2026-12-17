"use client";
import { useEffect, useRef, useState } from "react";
import { audio } from "@/lib/audio";

// Copy-window clock: a full-width bar that drains. Pink while open, warn in the last 30 s, bad in the last 10 s.
export function CountdownBar({ endsAt, total = 180, idle = false, watch = false }: { endsAt?: number; total?: number; idle?: boolean; watch?: boolean }) {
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
  const frac = idle ? 0 : Math.max(0, Math.min(1, left / total));
  const tone = idle ? "idle" : left === 0 ? "done" : left <= 10 ? "bad" : left <= 30 ? "warn" : "live";
  const mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, "0");
  return (
    <div className={`cd cd-${tone}`} role="timer" aria-label={idle ? `Copy window ${mm} minutes` : left === 0 ? "Copy window closed" : `${mm} minutes ${ss} seconds left to copy or fade`}>
      <span className="cd-t mono">{idle ? `${mm}:${ss}` : left === 0 ? "0:00" : `${mm}:${ss}`}</span>
      <span className="cd-track" aria-hidden="true">
        <span className="cd-fill" style={{ transform: `scaleX(${frac})` }} />
        {Array.from({ length: 6 }, (_, i) => <i key={i} style={{ left: `${((i + 1) / 6) * 100}%` }} />)}
      </span>
    </div>
  );
}
