"use client";
import { useQuery } from "@tanstack/react-query";
import { api, type Candle } from "./api";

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
