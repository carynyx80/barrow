"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Market } from "./api";
import { useWsEvent } from "./ws";

export function useMarkets() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["markets"],
    queryFn: () => api<{ asOfBlock: number | null; markets: Market[] }>("/v1/markets"),
    refetchInterval: 30_000,
    retry: 1,
  });
  useWsEvent((e) => {
    if (e.t !== "prices") return;
    qc.setQueryData<{ asOfBlock: number | null; markets: Market[] }>(["markets"], (old) => {
      if (!old) return old;
      const now = Date.now() / 1000;
      return {
        ...old,
        markets: old.markets.map((m) => {
          const u = e.markets.find((x) => x.id === m.id);
          if (!u) return m;
          return {
            ...m,
            index: u.index ?? m.index,
            updatedAt: u.updatedAt ?? m.updatedAt,
            ageSec: u.updatedAt ? Math.max(0, now - u.updatedAt) : m.ageSec,
            state: (u.state as Market["state"]) ?? m.state,
          };
        }),
      };
    });
  });
  return q;
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ ok: boolean; db: boolean; rpc: boolean; block: number | null }>("/healthz", { timeoutMs: 6000 }),
    refetchInterval: 60_000,
    retry: 0,
  });
}
