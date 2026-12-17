"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, type Gang } from "@/lib/api";
import { fmtAgo, fmtInt, toMs } from "@/lib/format";
import { Empty, Offline, Skel } from "./ui";

export function useGangs() {
  return useQuery({ queryKey: ["gangs"], queryFn: () => api<{ gangs: Gang[] }>("/v1/gangs"), refetchInterval: 30_000, retry: 1 });
}

const chCode = (i: number) => `G${String(i + 1).padStart(2, "0")}`;

/** Gangs as channels on a strip: code, name, members, last traffic. A channel that spoke in the last 10 min is warm. */
export function GangList({ limit, activeId, dense = false }: { limit?: number; activeId?: string; dense?: boolean }) {
  const { data, isLoading, isError, refetch } = useGangs();
  if (isLoading) return <ul className="gch-list">{Array.from({ length: 3 }, (_, i) => <li key={i} className="gch"><Skel w={28} h={12} /><Skel w="60%" h={14} /><Skel w={40} h={12} /></li>)}</ul>;
  if (isError) return <Offline what="API offline">Gangs load from the Squawk API, which is unreachable right now. <button className="linkbtn" onClick={() => void refetch()}>Retry</button></Offline>;
  const gangs = data?.gangs ?? [];
  if (!gangs.length) return <Empty title="No Gangs on the dial" code="NO CARRIER" action={<Link className="key key-pink key-sm" href="/gangs/new">Open the first room</Link>}>A Gang is a room where every member trade becomes a live call.</Empty>;
  return (
    <ul className={`gch-list ${dense ? "dense" : ""}`}>
      {(limit ? gangs.slice(0, limit) : gangs).map((g, i) => {
        const last = g.lastMessageAt ? toMs(g.lastMessageAt) : NaN;
        const warm = Number.isFinite(last) && Date.now() - last < 10 * 60_000;
        return (
          <li key={g.id}>
            <Link href={`/gangs/${g.id}`} className={`gch ${activeId === g.id ? "on" : ""}`} aria-current={activeId === g.id ? "page" : undefined}>
              <span className="gch-c mono">{chCode(i)}</span>
              <span className="gch-n"><b>{g.name}</b>{!dense && <small className="mono">{fmtInt(g.memberCount)} {g.memberCount === 1 ? "member" : "members"} · {fmtInt(g.messageCount)} msgs</small>}</span>
              <span className={`gch-m mono ${warm ? "warm" : ""}`}>{dense ? fmtInt(g.memberCount) : g.lastMessageAt ? fmtAgo(g.lastMessageAt) : "quiet"}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
