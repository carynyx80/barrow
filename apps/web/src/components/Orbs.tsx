"use client";
import { useEffect, useMemo, useRef } from "react";

// Dark-glass bubbles that light up around the cursor (radial mask follows --mx/--my).
function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

export function Orbs() {
  const ref = useRef<HTMLDivElement>(null);
  const orbs = useMemo(() => {
    const r = rng(4663);
    return Array.from({ length: 22 }, (_, i) => {
      const size = 40 + Math.pow(r(), 1.6) * 260;
      return {
        i, size, x: r() * 100, y: r() * 100, hue: r() < 0.22,
        dx: (r() - 0.5) * 60, dy: (r() - 0.5) * 60, dur: 14 + r() * 16, delay: -r() * 20,
      };
    });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let tx = 50, ty = 38, cx = 50, cy = 38;
    const move = (e: PointerEvent) => { tx = (e.clientX / window.innerWidth) * 100; ty = (e.clientY / window.innerHeight) * 100; if (!raf) raf = requestAnimationFrame(step); };
    const step = () => {
      cx += (tx - cx) * 0.14; cy += (ty - cy) * 0.14;
      el.style.setProperty("--mx", `${cx}%`); el.style.setProperty("--my", `${cy}%`);
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.05 ? requestAnimationFrame(step) : 0;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(raf); };
  }, []);
  return (
    <div className="orbs" ref={ref} aria-hidden="true">
      {orbs.map((o) => (
        <span key={o.i} className={`orb ${o.hue ? "orb-pink" : ""}`}
          style={{ width: o.size, height: o.size, left: `${o.x}%`, top: `${o.y}%`, ["--dx" as string]: `${o.dx}px`, ["--dy" as string]: `${o.dy}px`, animationDuration: `${o.dur}s`, animationDelay: `${o.delay}s` }} />
      ))}
    </div>
  );
}
