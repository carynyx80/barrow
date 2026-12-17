"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { api, ApiError, post, type GangDetail, type Message } from "@/lib/api";
import { useMe, useSiwe } from "@/lib/auth";
import { useWs, useWsEvent } from "@/lib/ws";
import { usePrefs } from "@/lib/prefs";
import { audio } from "@/lib/audio";
import { fmtTime, short, toMs } from "@/lib/format";
import { CallsFeed } from "./CallsFeed";
import { useGangs } from "./Gangs";
import { Icon } from "./Icon";
import { Empty, Offline, Skel } from "./ui";

export function GangRoom({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["gang", id], queryFn: () => api<GangDetail>(`/v1/gangs/${encodeURIComponent(id)}`), retry: 1 });
  const gangs = useGangs();
  const ws = useWs();
  const { chatSounds } = usePrefs();
  const me = useMe();
  const { isConnected } = useAccount();
  const { signIn, busy } = useSiwe();
  const [live, setLive] = useState<Message[]>([]);
  const [livePresence, setPresence] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"chat" | "floor">("chat");
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => ws.join(id), [ws.join, id]); // eslint-disable-line react-hooks/exhaustive-deps
  useWsEvent((e) => {
    if (e.t === "msg" && e.message.gangId === id) {
      setLive((l) => (l.some((m) => m.id === e.message.id) ? l : [...l, e.message]));
      if (chatSounds && e.message.kind === "chat" && e.message.author.address?.toLowerCase() !== me.data?.address.toLowerCase()) audio.play("tick");
    } else if (e.t === "presence" && e.gangId === id) setPresence(e.count);
    else if (e.t === "error") setErr(e.message);
  });

  const presence = livePresence ?? q.data?.presence ?? null;
  const base = q.data?.messages ?? [];
  const msgs = [...base, ...live.filter((m) => !base.some((b) => b.id === m.id))].sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [msgs.length]);

  const isMember = !!me.data && !!q.data?.members.some((m) => m.address.toLowerCase() === me.data!.address.toLowerCase());

  async function join() {
    setErr(null);
    try { await post(`/v1/gangs/${encodeURIComponent(id)}/join`); await qc.invalidateQueries({ queryKey: ["gang", id] }); audio.play("chime"); }
    catch (e) { setErr((e as Error).message); }
  }
  // Messages go over HTTP (cookie session, works cross-site); the room's WebSocket fans them out.
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    if (body.length > 500) { setErr("Keep it under 500 characters."); return; }
    setSending(true); setErr(null);
    try {
      const r = await post<{ message: Message }>(`/v1/gangs/${encodeURIComponent(id)}/messages`, { body });
      setLive((l) => (l.some((m) => m.id === r.message.id) ? l : [...l, r.message]));
      setText("");
      if (ws.status !== "open") ws.reconnect();
    } catch (x) {
      setErr(x instanceof ApiError && x.status === 401 ? "Your session expired. Sign in again." : (x as Error).message);
      if (x instanceof ApiError && x.status === 401) void qc.invalidateQueries({ queryKey: ["me"] });
    } finally {
      setSending(false);
    }
  }

  if (q.isError) {
    const nf = q.error instanceof ApiError && q.error.status === 404;
    return nf ? <Empty title="This Gang doesn't exist" action={<Link className="btn" href="/gangs">All Gangs</Link>}>It may have been removed, or the link is wrong.</Empty>
      : <Offline what="API offline">This room loads from the Squawk API, which is unreachable right now. <button className="mini" onClick={() => void q.refetch()}>Retry</button></Offline>;
  }

  const g = q.data?.gang;
  return (
    <>
      <div className="mobile-tabs seg" role="tablist" aria-label="Room view" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>Chat</button>
        <button role="tab" aria-selected={tab === "floor"} className={tab === "floor" ? "on" : ""} onClick={() => setTab("floor")}>Floor</button>
      </div>
      <div className="room" data-tab={tab}>
        <nav className="room-list" aria-label="Rooms">
          {(gangs.data?.gangs ?? []).map((x) => (
            <Link key={x.id} href={`/gangs/${x.id}`} className={x.id === id ? "on" : ""}><span>{x.name}</span><span className="mono muted">{x.memberCount}</span></Link>
          ))}
          <Link href="/gangs/new" className="xlink" style={{ border: 0 }}><span>+ Start a Gang</span></Link>
        </nav>

        <section className="chat room-chat" aria-label="Chat">
          <header className="chat-h">
            <div>
              {g ? <b>{g.name}</b> : <Skel w={140} h={18} />}
              <div className="muted-sm">{g ? `${g.memberCount} members` : ""}{presence !== null ? ` · ${presence} here now` : ""}</div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className={`onair ${ws.status === "open" ? "on" : ""}`} title={ws.status === "open" ? "Live updates connected" : "Live updates disconnected; reconnecting"}><i />{ws.status === "open" ? "LIVE" : ws.status === "connecting" ? "CONNECTING" : "OFFLINE"}</span>
              {me.data && !isMember && q.data && <button className="btn btn-pink" onClick={() => void join()}>Join</button>}
            </div>
          </header>
          <div className="chat-scroll" ref={scroller} aria-live="polite">
            {q.isLoading ? Array.from({ length: 4 }, (_, i) => <div key={i} className="msg"><Skel w={30} h={30} r={9} /><div style={{ display: "grid", gap: 6 }}><Skel w="30%" h={10} /><Skel w="70%" /></div></div>)
              : msgs.length === 0 ? <div className="muted-sm" style={{ margin: "auto", textAlign: "center" }}>Quiet room. Say something to open the floor.</div>
              : msgs.map((m) => m.kind === "system" ? (
                <div key={m.id} className="msg sys" role="note">{m.body}<span className="sr-only"> (system message, {fmtTime(m.createdAt)})</span></div>
              ) : (
                <div key={m.id} className="msg">
                  <span className="avatar" aria-hidden="true">{(m.author.handle ?? m.author.address?.slice(2) ?? "??").slice(0, 2).toUpperCase()}</span>
                  <div><div className="msg-h"><b>{m.author.handle ? `@${m.author.handle}` : short(m.author.address) || "unknown"}</b><span>{fmtTime(m.createdAt)}</span></div><p>{m.body}</p></div>
                </div>
              ))}
          </div>
          <footer className="chat-f">
            {err && <div className="note bad" role="alert" style={{ margin: 0 }}>{err}</div>}
            {!isConnected ? (
              <div className="note info" style={{ margin: 0 }}>Connect a wallet from the top bar to talk in this room.</div>
            ) : !me.data ? (
              <button className="btn btn-pink" onClick={() => void signIn()} disabled={busy || me.isError}>{me.isError ? "Sign-in unavailable: API offline" : busy ? "Check your wallet…" : "Sign in with wallet to chat"}</button>
            ) : (
              <form className="chat-form" onSubmit={send}>
                <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Talk to the room" maxLength={500} aria-label="Message" />
                <button className="sendbtn" disabled={!text.trim() || sending} aria-label="Send"><Icon name="send" size={18} /></button>
              </form>
            )}
            <div className="banner-scam">Squawk never DMs you. Nobody here needs your seed phrase.</div>
          </footer>
        </section>

        <aside className="room-side" style={{ display: "grid", gap: 20 }}>
          <div>
            <div className="sect-h"><h2>Floor</h2><span className="sect-aside">Open calls</span></div>
            <CallsFeed gangId={id} emptyText="No calls in this Gang yet. Member trades land here with a 3:00 copy window." />
          </div>
          <div className="panel-2">
            <div className="panel-h"><h3>Members</h3><span className="muted-sm">{q.data?.members.length ?? ""}</span></div>
            {q.isLoading ? <Skel w="60%" /> : (q.data?.members ?? []).length === 0 ? <p className="muted-sm">No members yet.</p> : (
              <ul className="kv-list">{q.data!.members.slice(0, 30).map((m) => <li key={m.address}><span className="mono">{m.handle ? `@${m.handle}` : short(m.address)}</span><em className={m.role === "OWNER" ? "pink" : ""}>{m.role.toLowerCase()}</em></li>)}</ul>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
