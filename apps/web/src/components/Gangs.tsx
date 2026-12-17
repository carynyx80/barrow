"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, type Gang } from "@/lib/api";
import { fmtAgo, fmtInt } from "@/lib/format";
import { Empty, Offline, Skel } from "./ui";

export function useGangs() {
  return useQuery({ queryKey: ["gangs"], queryFn: () => api<{ gangs: Gang[] }>("/v1/gangs"), refetchInterval: 30_000, retry: 1 });
}

export function GangList({ limit, activeId }: { limit?: number; activeId?: string }) {
  const { data, isLoading, isError, refetch } = useGangs();
  if (isLoading) return <div className="gang-list">{Array.from({ length: 3 }, (_, i) => <div key={i} className="gang-row"><Skel w={40} h={40} r={12} /><div style={{ display: "grid", gap: 6 }}><Skel w="60%" /><Skel w="40%" h={10} /></div><Skel w={50} h={12} /></div>)}</div>;
  if (isError) return <Offline what="API offline">Gangs load from the Squawk API, which is unreachable right now. <button className="mini" onClick={() => void refetch()}>Retry</button></Offline>;
  const gangs = data?.gangs ?? [];
  if (!gangs.length) return <Empty title="No Gangs yet" action={<Link className="btn btn-pink" href="/gangs/new">Start the first Gang</Link>}>A Gang is a room where every member trade becomes a live call.</Empty>;
  return (
    <div className="gang-list">
      {(limit ? gangs.slice(0, limit) : gangs).map((g) => (
        <Link key={g.id} href={`/gangs/${g.id}`} className="gang-row" aria-current={activeId === g.id ? "page" : undefined}>
          <span className="gang-av">{g.name.slice(0, 2).toUpperCase()}</span>
          <div><b>{g.name}</b><small>{fmtInt(g.memberCount)} {g.memberCount === 1 ? "member" : "members"} · {fmtInt(g.messageCount)} messages</small></div>
          <span className="gang-meta">{g.lastMessageAt ? fmtAgo(g.lastMessageAt) : "quiet"}</span>
        </Link>
      ))}
    </div>
  );
}
