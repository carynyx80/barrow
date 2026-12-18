"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, type Gang } from "@/lib/api";
import { fmtAgo, fmtInt, toMs } from "@/lib/format";
import { Empty, Offline, Skel } from "./ui";

export function useGangs() {
  return useQuery({ queryKey: ["gangs"], queryFn: () => api<{ gangs: Gang[] }>("/v1/gangs"), refetchInterval: 30_000, retry: 1 });
}

const warmOf = (g: Gang) => { const t = g.lastMessageAt ? toMs(g.lastMessageAt) : NaN; return Number.isFinite(t) && Date.now() - t < 10 * 60_000; };

/** Rooms as a plain list: name, members and lines, last traffic. A room that spoke in the last 10 min says "active". */
export function GangList({ limit, activeId, dense = false }: { limit?: number; activeId?: string; dense?: boolean }) {
  const { data, isLoading, isError, refetch } = useGangs();
  if (isLoading) return <ul className="gl-list">{Array.from({ length: 3 }, (_, i) => <li key={i} className="gl"><Skel w="60%" h={14} /></li>)}</ul>;
  if (isError) return <Offline what="API offline">Gangs load from the Squawk API, which is unreachable right now. <button className="linkbtn" onClick={() => void refetch()}>Retry</button></Offline>;
  const gangs = data?.gangs ?? [];
  if (!gangs.length) return <Empty title="No Gangs yet." code="Rooms" action={<Link className="btn btn-primary btn-sm" href="/gangs/new">Open the first room</Link>}>A Gang is a room where every member trade becomes a live call.</Empty>;
  return (
    <ul className={`gl-list ${dense ? "dense" : ""}`}>
      {(limit ? gangs.slice(0, limit) : gangs).map((g) => {
        const warm = warmOf(g);
        return (
          <li key={g.id}>
            <Link href={`/gangs/${g.id}`} className={`gl ${activeId === g.id ? "on" : ""}`} aria-current={activeId === g.id ? "page" : undefined}>
              <span className="gl-n">{g.name}</span>
              {!dense && <span className="gl-m">{fmtInt(g.memberCount)} {g.memberCount === 1 ? "member" : "members"} · {fmtInt(g.messageCount)} lines</span>}
              <span className={`gl-t ${warm ? "warm" : ""}`}>{dense ? fmtInt(g.memberCount) : warm ? "active" : g.lastMessageAt ? fmtAgo(g.lastMessageAt) : "quiet"}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Room totals in one line of figures. */
export function GangStats() {
  const { data } = useGangs();
  const gangs = data?.gangs ?? [];
  const warmN = gangs.filter(warmOf).length;
  const cells: [string, string][] = [
    ["Rooms", data ? fmtInt(gangs.length) : "—"],
    ["Active, last 10 min", data ? fmtInt(warmN) : "—"],
    ["Members", data ? fmtInt(gangs.reduce((a, g) => a + g.memberCount, 0)) : "—"],
    ["Lines", data ? fmtInt(gangs.reduce((a, g) => a + g.messageCount, 0)) : "—"],
  ];
  return (
    <dl className="figs">
      {cells.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}
