"use client";
import { useQuery } from "@tanstack/react-query";
import { api, type Call } from "@/lib/api";
import { GhostCard, TradeCard } from "./TradeCard";
import { Offline, Skel } from "./ui";

export function useCalls(gangId?: string) {
  return useQuery({
    queryKey: ["calls", gangId ?? "all"],
    queryFn: () => api<{ calls: Call[]; contractsDeployed: boolean }>(`/v1/calls${gangId ? `?gangId=${encodeURIComponent(gangId)}` : ""}`),
    refetchInterval: 15_000,
    retry: 1,
  });
}

export function CallsFeed({ gangId, emptyText }: { gangId?: string; emptyText?: string }) {
  const { data, isLoading, isError } = useCalls(gangId);
  if (isLoading) return <div className="calls-list"><div className="tcard ghost"><Skel w="50%" h={18} /><Skel w="80%" /><Skel w="100%" h={52} r={20} /></div></div>;
  if (isError) return <div className="calls-list"><Offline what="Call feed offline">Calls are built from on-chain events by the Squawk API, which is unreachable. Nothing is shown rather than something made up.</Offline><GhostCard /></div>;
  const calls = data?.calls ?? [];
  if (!calls.length)
    return (
      <div className="calls-list">
        <GhostCard text={emptyText ?? (data?.contractsDeployed ? "No calls yet. When a member trades, the call lands here with a 3:00 copy window." : "No calls yet. Calls start when the Squawk contracts are deployed; each one is an on-chain event with a 3:00 copy window.")} />
      </div>
    );
  return <div className="calls-list">{calls.map((c) => <TradeCard key={c.id} call={c} contractsDeployed={data?.contractsDeployed} />)}</div>;
}
