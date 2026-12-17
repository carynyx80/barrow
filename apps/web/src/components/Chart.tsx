"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtPrice } from "@/lib/format";
import { roundsOf, useCandles } from "./Scope";

const hhmm = (t: number) => {
  const d = new Date(t * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};
const niceStep = (span: number, n: number) => {
  const raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
};

/**
 * Index chart drawn as a step line: the index holds its value until the next stored oracle round,
 * so a step is the honest shape for sparse rounds. Dots mark real rounds; the dashed tail is the
 * time since the last one. A crosshair reads the held value at any time.
 */
export function IndexChart({ marketId, hasFeed, live }: { marketId: string; hasFeed: boolean; live?: number | null }) {
  const [tf, setTf] = useState<"5m" | "1h">("5m");
  const q = useCandles(marketId, tf, hasFeed);
  const rounds = useMemo(() => roundsOf(q.data?.candles), [q.data]);
  const box = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(900);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 600 ? 260 : 440, PL = 0, PR = W < 600 ? 64 : 84, PT = 24, PB = 34;
  const geo = useMemo(() => {
    if (rounds.length === 0) return null;
    const t0 = rounds[0][0];
    const nowT = Math.max(rounds[rounds.length - 1][0], Math.floor(Date.now() / 1000));
    const t1 = nowT === t0 ? t0 + 300 : nowT;
    const vals = rounds.map((r) => r[1]).concat(live && Number.isFinite(live) ? [live] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo || hi * 0.002) * 0.18;
    lo -= pad; hi += pad;
    const x = (t: number) => PL + ((t - t0) / (t1 - t0)) * (W - PL - PR);
    const y = (v: number) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
    let line = `M${x(rounds[0][0]).toFixed(1)} ${y(rounds[0][1]).toFixed(1)}`;
    for (let i = 1; i < rounds.length; i++) line += ` H${x(rounds[i][0]).toFixed(1)} V${y(rounds[i][1]).toFixed(1)}`;
    const lastX = x(rounds[rounds.length - 1][0]);
    const lastY = y(rounds[rounds.length - 1][1]);
    const area = `${line} H${lastX.toFixed(1)} V${H - PB} H${x(rounds[0][0]).toFixed(1)} Z`;
    const step = niceStep(hi - lo, 5);
    const yt: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) yt.push(v);
    const xt: number[] = [];
    const span = t1 - t0, maxL = Math.max(3, Math.floor((W - PR) / 70)), xs = [900, 1800, 3600, 7200, 10800, 21600, 43200, 86400].find((v) => span / v <= maxL) ?? 86400;
    for (let t = Math.ceil(t0 / xs) * xs; t <= t1; t += xs) if (x(t) > 24 && x(t) < W - PR - 24) xt.push(t);
    return { t0, t1, lo, hi, x, y, line, area, lastX, lastY, yt, xt, tail: x(t1) };
  }, [rounds, live, W, H, PR]);

  const held = (t: number) => {
    let v = rounds[0][1], k = 0;
    for (let i = 0; i < rounds.length; i++) { if (rounds[i][0] <= t) { v = rounds[i][1]; k = i; } else break; }
    return { v, k };
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!geo || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const u = Math.max(0, Math.min(1, (px - PL) / (W - PL - PR)));
    setHover(geo.t0 + u * (geo.t1 - geo.t0));
  };

  const h = geo && hover !== null ? { t: hover, ...held(hover) } : null;
  const last = rounds.length ? rounds[rounds.length - 1] : null;
  const summary = geo && last ? `${marketId} index, ${rounds.length} stored rounds from ${hhmm(rounds[0][0])} to ${hhmm(last[0])} UTC, low ${fmtPrice(Math.min(...rounds.map((r) => r[1])))}, high ${fmtPrice(Math.max(...rounds.map((r) => r[1])))}, last ${fmtPrice(last[1])}` : "";

  return (
    <div className="chart">
      <div className="chart-bar">
        <div className="chart-read mono" aria-live="off">
          {h ? (
            <><span className="lbl">{hhmm(h.t)} UTC</span><b>{fmtPrice(h.v)}</b><span className="t-muted">held from round {h.k + 1} of {rounds.length}</span></>
          ) : last ? (
            <><span className="lbl">Last round {hhmm(last[0])} UTC</span><b>{fmtPrice(last[1])}</b><span className="t-muted">{rounds.length} stored rounds</span></>
          ) : <span className="lbl">Index rounds</span>}
        </div>
        <div className="tf" role="group" aria-label="Timeframe">
          {(["5m", "1h"] as const).map((t) => <button key={t} className={tf === t ? "on" : ""} aria-pressed={tf === t} onClick={() => setTf(t)}>{t}</button>)}
        </div>
      </div>
      <div className="chart-box" ref={wrap} style={{ height: H }}>
        {geo ? (
          <svg ref={box} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="chart-svg" role="img" aria-label={summary}
            onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
            {geo.yt.filter((v) => !(live && Number.isFinite(live) && Math.abs(geo.y(v) - geo.y(live)) < 16)).map((v) => (
              <g key={v}>
                <line x1={PL} x2={W - PR} y1={geo.y(v)} y2={geo.y(v)} className="ch-grid" />
                <text x={W - PR + 10} y={geo.y(v) + 4} className="ch-ax">{fmtPrice(v, { max: v >= 1000 ? 0 : 2, min: v >= 1000 ? 0 : 2 })}</text>
              </g>
            ))}
            {geo.xt.map((t) => (
              <g key={t}>
                <line x1={geo.x(t)} x2={geo.x(t)} y1={PT} y2={H - PB} className="ch-grid v" />
                <text x={geo.x(t)} y={H - 10} className="ch-ax c">{hhmm(t)}</text>
              </g>
            ))}
            <line x1={W - PR} x2={W - PR} y1={PT} y2={H - PB} className="ch-axis" />
            <path d={geo.area} className="ch-area" />
            <path d={geo.line} className="ch-line" vectorEffect="non-scaling-stroke" />
            <path d={`M${geo.lastX} ${geo.lastY} H${geo.tail}`} className="ch-tail" vectorEffect="non-scaling-stroke" />
            {last && <rect x={geo.x(last[0]) - 3} y={geo.y(last[1]) - 3} width={6} height={6} className="ch-dot ch-dot-last" />}
            {h && rounds.slice(Math.max(0, h.k - 3), h.k + 4).map(([t, v], j) => {
              const i = Math.max(0, h.k - 3) + j;
              return <rect key={i} x={geo.x(t) - 2.5} y={geo.y(v) - 2.5} width={5} height={5} className={`ch-dot ${i === h.k ? "on" : ""}`} style={{ opacity: 1 - Math.abs(i - h.k) * 0.24 }} />;
            })}
            {live && Number.isFinite(live) && (
              <g>
                <line x1={PL} x2={W - PR} y1={geo.y(live)} y2={geo.y(live)} className="ch-live" vectorEffect="non-scaling-stroke" />
                <rect x={W - PR + 2} y={geo.y(live) - 11} width={PR - 4} height={22} className="ch-tag" />
                <text x={W - PR + 8} y={geo.y(live) + 4} className="ch-tag-t">{fmtPrice(live, { max: live >= 1000 ? 0 : 2, min: live >= 1000 ? 0 : 2 })}</text>
              </g>
            )}
            {h && (
              <g className="ch-x">
                <line x1={geo.x(h.t)} x2={geo.x(h.t)} y1={PT} y2={H - PB} vectorEffect="non-scaling-stroke" />
                <line x1={PL} x2={W - PR} y1={geo.y(h.v)} y2={geo.y(h.v)} vectorEffect="non-scaling-stroke" />
              </g>
            )}
          </svg>
        ) : null}
        {!hasFeed ? (
          <div className="chart-empty"><span className="mono">NO FEED</span><b>No verified price feed</b><p>This market stays gated until a verified on-chain feed exists.</p></div>
        ) : q.isLoading ? (
          <div className="chart-empty"><span className="mono">TUNING</span><b>Reading stored rounds…</b></div>
        ) : q.isError ? (
          <div className="chart-empty"><span className="mono">NO SIGNAL</span><b>Chart offline</b><p>Rounds come from the Squawk API, which is unreachable.</p></div>
        ) : rounds.length === 0 ? (
          <div className="chart-empty"><span className="mono">STANDBY</span><b>No stored rounds yet</b><p>The API records each new feed round as it lands. The trace appears once rounds are stored.</p></div>
        ) : null}
      </div>
      <p className="chart-cap mono">Step line = index held between stored Chainlink rounds · hover marks the stored rounds · dashed = time since the last round. PnL and liquidation use the index, never the mark.</p>
    </div>
  );
}
