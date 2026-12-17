"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Candle } from "@/lib/api";

export function IndexChart({ marketId, hasFeed }: { marketId: string; hasFeed: boolean }) {
  const [tf, setTf] = useState<"5m" | "1h">("5m");
  const box = useRef<HTMLDivElement>(null);
  const q = useQuery({
    queryKey: ["candles", marketId, tf],
    queryFn: () => api<{ candles: Candle[] }>(`/v1/markets/${encodeURIComponent(marketId)}/candles?tf=${tf}`),
    refetchInterval: 60_000,
    enabled: hasFeed,
    retry: 1,
  });
  const candles = q.data?.candles ?? [];
  useEffect(() => {
    if (!box.current || candles.length === 0) return;
    let disposed = false;
    let cleanup = () => {};
    void import("lightweight-charts").then(({ createChart, ColorType, CrosshairMode }) => {
      if (disposed || !box.current) return;
      const terminal = document.documentElement.dataset.mode === "terminal";
      const chart = createChart(box.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#86868e", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11 },
        grid: { vertLines: { color: terminal ? "#1a1016" : "#111113" }, horzLines: { color: terminal ? "#1a1016" : "#111113" } },
        rightPriceScale: { borderColor: "#242427" },
        timeScale: { borderColor: "#242427", timeVisible: true, secondsVisible: false },
        crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#ff37c7", labelBackgroundColor: "#ff37c7" }, horzLine: { color: "#ff37c7", labelBackgroundColor: "#ff37c7" } },
      });
      const s = chart.addCandlestickSeries({
        upColor: "#7ee0a1", downColor: "#ff6b6b", borderUpColor: "#7ee0a1", borderDownColor: "#ff6b6b", wickUpColor: "#7ee0a1", wickDownColor: "#ff6b6b",
      });
      const seen = new Set<number>();
      const rows = candles
        .map((c) => ({ time: (c.t > 1e12 ? Math.floor(c.t / 1000) : c.t) as import("lightweight-charts").UTCTimestamp, open: +c.o, high: +c.h, low: +c.l, close: +c.c }))
        .sort((a, b) => a.time - b.time)
        .filter((r) => (seen.has(r.time) ? false : (seen.add(r.time), true)));
      s.setData(rows);
      chart.timeScale().fitContent();
      cleanup = () => chart.remove();
    });
    return () => { disposed = true; cleanup(); };
  }, [candles]);

  return (
    <div>
      <div className="chart-box">
        <div className="chart-el" ref={box} />
        {!hasFeed ? (
          <div className="chart-empty"><div><b>No verified price feed</b>This market stays gated until a verified on-chain feed exists.</div></div>
        ) : q.isLoading ? (
          <div className="chart-empty"><div className="skel" style={{ width: "86%", height: "70%", borderRadius: 16 }} /></div>
        ) : q.isError ? (
          <div className="chart-empty"><div><b>Chart offline</b>Candles come from index rounds stored by the Squawk API, which is unreachable.</div></div>
        ) : candles.length === 0 ? (
          <div className="chart-empty"><div><b>No stored rounds yet</b>The API records each new feed round as it lands. Candles appear once enough rounds are stored.</div></div>
        ) : null}
      </div>
      <div className="chart-cap">
        <span>Index candles from stored oracle rounds. PnL and liquidation use the index, never the mark.</span>
        <div className="tf" role="group" aria-label="Timeframe">
          {(["5m", "1h"] as const).map((t) => <button key={t} className={tf === t ? "on" : ""} onClick={() => setTf(t)}>{t}</button>)}
        </div>
      </div>
    </div>
  );
}
