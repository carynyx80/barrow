"use client";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Candle } from "@/lib/api";

export function useCandles(marketId: string, tf: "5m" | "1h" = "5m", enabled = true) {
  return useQuery({
    queryKey: ["candles", marketId, tf],
    queryFn: () => api<{ candles: Candle[] }>(`/v1/markets/${encodeURIComponent(marketId)}/candles?tf=${tf}`),
    refetchInterval: 60_000,
    enabled,
    retry: 1,
  });
}

/** Stored oracle rounds as [unix seconds, close] sorted and de-duplicated. */
export function roundsOf(candles: Candle[] | undefined): [number, number][] {
  if (!candles?.length) return [];
  const seen = new Set<number>();
  return candles
    .map((c) => [c.t > 1e12 ? Math.floor(c.t / 1000) : c.t, Number(c.c)] as [number, number])
    .filter(([t, v]) => Number.isFinite(v) && (seen.has(t) ? false : (seen.add(t), true)))
    .sort((a, b) => a[0] - b[0]);
}

/**
 * Broadcast scope: the real stored rounds drawn as a pink phosphor trace that a beam sweeps across,
 * left to right. Behind the beam the trace glows and decays; ahead of it the previous sweep lingers
 * as a faint afterimage. Hover reads the stored round under the pointer. With no rounds it draws a
 * flat line: no signal, no invention. Reduced motion draws one static frame.
 */
export function Scope({ values, times, className, sweepMs = 6400, label, fmt }: {
  values: number[]; times?: number[]; className?: string; sweepMs?: number; label?: string; fmt?: (v: number) => string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const reduced = document.documentElement.dataset.motion === "reduced";
    const mono = getComputedStyle(document.documentElement).getPropertyValue("--f-mono").trim() || "ui-monospace, monospace";
    let W = 0, H = 0, dpr = 1, raf = 0, visible = true;
    const t0 = performance.now();
    let pts: [number, number][] = [];
    let hover: number | null = null;
    const n = values.length;
    let lo = 0, hi = 1;
    const PAD_T = 0.12, PAD_B = 0.14;
    const yOf = (v: number) => H * (1 - PAD_B) - ((v - lo) / (hi - lo || 1)) * H * (1 - PAD_T - PAD_B);

    const layout = () => {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (n < 2) { pts = [[0, H * 0.56], [W, H * 0.56]]; return; }
      lo = Infinity; hi = -Infinity;
      for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi === lo) { hi += Math.abs(hi) * 0.0005 || 1; lo -= Math.abs(lo) * 0.0005 || 1; }
      // Resample to an even beam: step-hold between stored rounds (the index holds until the next round).
      const N = Math.max(160, Math.round(W / 3));
      pts = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        pts.push([u * W, yOf(values[Math.min(n - 1, Math.floor(u * (n - 1) + 1e-9))])]);
      }
    };

    const grat = () => {
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(246,246,247,0.045)";
      ctx.beginPath();
      for (let i = 1; i < 10; i++) { const x = Math.round((W * i) / 10) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let i = 1; i < 6; i++) { const y = Math.round((H * i) / 6) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
      // minor ticks on the centre axes and along the edges, like a real graticule
      ctx.strokeStyle = "rgba(246,246,247,0.13)";
      ctx.beginPath();
      const cy = Math.round(H / 2) + 0.5, cx = Math.round(W / 2) + 0.5;
      for (let i = 0; i <= 50; i++) {
        const x = Math.round((W * i) / 50) + 0.5, k = i % 5 === 0 ? 5 : 3;
        ctx.moveTo(x, cy - k); ctx.lineTo(x, cy + k);
        ctx.moveTo(x, 0); ctx.lineTo(x, k); ctx.moveTo(x, H); ctx.lineTo(x, H - k);
      }
      for (let i = 0; i <= 30; i++) {
        const y = Math.round((H * i) / 30) + 0.5, k = i % 5 === 0 ? 5 : 3;
        ctx.moveTo(cx - k, y); ctx.lineTo(cx + k, y);
      }
      ctx.stroke();
    };

    const seg = (from: number, to: number) => {
      ctx.beginPath();
      ctx.moveTo(pts[from][0], pts[from][1]);
      for (let i = from + 1; i <= to; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, W, H);
      grat();
      const last = pts.length - 1;
      const head = reduced ? W : (((now - t0) % sweepMs) / sweepMs) * W;
      const hi_ = Math.min(last, Math.max(0, Math.round((head / W) * last)));
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (n < 2) {
        ctx.strokeStyle = "rgba(246,246,247,0.22)"; ctx.lineWidth = 1.5; seg(0, last);
        return;
      }
      if (reduced) {
        ctx.shadowColor = "rgba(255,55,199,0.55)"; ctx.shadowBlur = 8;
        ctx.strokeStyle = "rgba(255,55,199,0.9)"; ctx.lineWidth = 1.75; seg(0, last);
        ctx.shadowBlur = 0;
      } else {
        // afterimage of the previous sweep, ahead of the beam
        if (hi_ < last) { ctx.strokeStyle = "rgba(255,55,199,0.26)"; ctx.lineWidth = 1.25; seg(hi_, last); }
        // decaying trail behind the beam, drawn in bands so the alpha falls off
        const bands = 14, span = Math.max(1, Math.round(last * 0.34));
        for (let b = bands - 1; b >= 0; b--) {
          const a0 = Math.max(0, hi_ - Math.round(((b + 1) / bands) * span)), a1 = Math.max(0, hi_ - Math.round((b / bands) * span));
          if (a1 <= a0) continue;
          const a = 0.95 * Math.exp(-b / 4.2);
          ctx.strokeStyle = `rgba(255,55,199,${a.toFixed(3)})`;
          ctx.lineWidth = b < 3 ? 2 : 1.5;
          if (b < 4) { ctx.shadowColor = "rgba(255,55,199,0.8)"; ctx.shadowBlur = 10 - b * 2; } else ctx.shadowBlur = 0;
          seg(a0, a1);
        }
        ctx.shadowBlur = 0;
        // older part of this sweep, before the trail
        const tail = Math.max(0, hi_ - span);
        if (tail > 0) { ctx.strokeStyle = "rgba(255,55,199,0.34)"; ctx.lineWidth = 1.25; seg(0, tail); }
        // the beam: hairline cursor and a hot spot where it meets the trace
        ctx.strokeStyle = "rgba(255,120,220,0.18)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(head) + 0.5, 0); ctx.lineTo(Math.round(head) + 0.5, H); ctx.stroke();
        ctx.shadowColor = "rgba(255,55,199,1)"; ctx.shadowBlur = 14;
        ctx.fillStyle = "#ffd6f3";
        ctx.beginPath(); ctx.arc(head, pts[hi_][1], 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      }
      // trigger level: the latest stored round, marked on the right edge
      const ty = yOf(values[n - 1]);
      ctx.fillStyle = "#ff37c7";
      ctx.beginPath(); ctx.moveTo(W, ty); ctx.lineTo(W - 7, ty - 4.5); ctx.lineTo(W - 7, ty + 4.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(255,55,199,0.28)"; ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(0, Math.round(ty) + 0.5); ctx.lineTo(W - 8, Math.round(ty) + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      // hover readout: the stored round under the pointer
      if (hover !== null) {
        const i = Math.min(n - 1, Math.max(0, Math.floor((hover / W) * (n - 1) + 0.5)));
        const x = (i / (n - 1)) * W, y = yOf(values[i]);
        ctx.strokeStyle = "rgba(246,246,247,0.35)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); ctx.stroke();
        ctx.fillStyle = "#f6f6f7"; ctx.fillRect(x - 3, y - 3, 6, 6);
        const t = times?.[i];
        const txt = `${fmt ? fmt(values[i]) : values[i].toFixed(2)}${t ? "  " + new Date(t * 1000).toISOString().slice(11, 16) + " UTC" : ""}`;
        ctx.font = `500 11px ${mono}`;
        const w = ctx.measureText(txt).width + 14;
        const bx = Math.min(W - w - 2, Math.max(2, x + 8)), by = Math.max(2, Math.min(H - 22, y - 28));
        ctx.fillStyle = "rgba(0,0,0,0.92)"; ctx.fillRect(bx, by, w, 20);
        ctx.strokeStyle = "rgba(246,246,247,0.25)"; ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, 19);
        ctx.fillStyle = "#f6f6f7"; ctx.fillText(txt, bx + 7, by + 14);
      }
    };

    const loop = (now: number) => {
      if (visible && !document.hidden) draw(now);
      raf = requestAnimationFrame(loop);
    };
    layout();
    if (reduced) draw(0); else raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => { layout(); if (reduced) draw(0); });
    ro.observe(cv);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(cv);
    const move = (e: PointerEvent) => { if (n < 2) return; const r = cv.getBoundingClientRect(); hover = e.clientX - r.left; if (reduced) draw(0); };
    const leave = () => { hover = null; if (reduced) draw(0); };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerleave", leave); };
  }, [values, times, sweepMs, fmt]);
  return <canvas ref={ref} className={`scope ${className ?? ""}`} role="img" aria-label={label ?? "Index trace from stored oracle rounds"} />;
}
