"use client";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Call } from "@/lib/api";
import { audio } from "@/lib/audio";
import { usePrefs } from "@/lib/prefs";
import { useWs, useWsEvent } from "@/lib/ws";
import { toMs } from "@/lib/format";
import { GhostCard, TradeCard } from "./TradeCard";
import { Offline, Skel } from "./ui";

type CallsResp = { calls: Call[] };
const key = (gangId?: string) => ["calls", gangId ?? "floor"];

export function useCalls(gangId?: string) {
  const qc = useQueryClient();
  const ws = useWs();
  const { callSounds } = usePrefs();
  // Rooms get their own calls; the floor channel carries every public call.
  useEffect(() => ws.join(gangId ?? "floor"), [ws.join, gangId]); // eslint-disable-line react-hooks/exhaustive-deps
  useWsEvent((e) => {
    if (e.t !== "call" && e.t !== "call-update") return;
    const c = e.call;
    if (gangId && c.gangId !== gangId) return;
    let fresh = false;
    qc.setQueryData<CallsResp>(key(gangId), (o) => {
      const list = o?.calls ?? [];
      const has = list.some((x) => x.id === c.id);
      fresh = !has && e.t === "call";
      return { calls: has ? list.map((x) => (x.id === c.id ? { ...x, ...c } : x)) : e.t === "call" ? [c, ...list] : list };
    });
    if (fresh && callSounds) audio.play("chime");
  });
  return useQuery({
    queryKey: key(gangId),
    queryFn: () => api<CallsResp>(`/v1/calls?status=open${gangId ? `&gangId=${encodeURIComponent(gangId)}` : ""}`),
    refetchInterval: 20_000,
    retry: 1,
  });
}

/** Open windows first, newest first; closed calls drop off a minute after their window. */
export function liveCalls(calls: Call[] | undefined) {
  const now = Date.now();
  return (calls ?? []).filter((c) => toMs(c.windowEnds) > now - 60_000).sort((a, b) => toMs(b.postedAt) - toMs(a.postedAt));
}

export function CallsFeed({ gangId, emptyText, skipFirst = false }: { gangId?: string; emptyText?: string; skipFirst?: boolean }) {
  const { data, isLoading, isError } = useCalls(gangId);
  if (isLoading) return <div className="cues"><Skel w="100%" h={120} /></div>;
  if (isError) return <div className="cues"><Offline what="Calls offline">Calls come from the Barrow API, which is unreachable. Nothing is shown rather than something made up.</Offline></div>;
  const calls = liveCalls(data?.calls).slice(skipFirst ? 1 : 0);
  if (!calls.length) return skipFirst ? <p className="cues-none">No other call is open.</p> : <div className="cues"><GhostCard text={emptyText} /></div>;
  return <div className="cues">{calls.map((c) => <TradeCard key={c.id} call={c} />)}</div>;
}
