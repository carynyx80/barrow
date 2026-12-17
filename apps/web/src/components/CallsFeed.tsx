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
  if (isLoading) return <div className="cues"><div className="cue cue-ghost"><Skel w="40%" h={12} /><Skel w="70%" h={28} /><Skel w="100%" h={8} /></div></div>;
  if (isError) return <div className="cues"><Offline what="Call wire offline">Calls are built from on-chain events by the Squawk API, which is unreachable. Nothing is shown rather than something made up.</Offline></div>;
  const calls = data?.calls ?? [];
  if (!calls.length)
    return (
      <div className="cues">
        <GhostCard text={emptyText ?? (data?.contractsDeployed
          ? "When a member trades, the call cuts in here with three minutes on the clock."
          : "The wire is quiet because the Squawk contracts aren't deployed. Each call will be an on-chain event with three minutes on the clock.")} />
      </div>
    );
  return <div className="cues">{calls.map((c) => <TradeCard key={c.id} call={c} contractsDeployed={data?.contractsDeployed} />)}</div>;
}
