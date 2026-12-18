"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { api, ApiError, post, type Call, type GangDetail, type Message } from "@/lib/api";
import { useMe, useSiwe } from "@/lib/auth";
import { useWs, useWsEvent } from "@/lib/ws";
import { usePrefs } from "@/lib/prefs";
import { audio } from "@/lib/audio";
import { fmtInt, short, toMs } from "@/lib/format";
import { useCalls } from "./CallsFeed";
import { GangList } from "./Gangs";
import { TradeCard } from "./TradeCard";
import { Wire } from "./Shell";
import { Empty, Offline, Skel } from "./ui";

const hm = (t: number | string) => {
  const ms = toMs(t);
  if (!Number.isFinite(ms)) return "--:--";
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
};

type Item = { k: "msg"; at: number; m: Message } | { k: "call"; at: number; c: Call };

export function GangRoom({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["gang", id], queryFn: () => api<GangDetail>(`/v1/gangs/${encodeURIComponent(id)}`), retry: 1 });
  const calls = useCalls(id);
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
  const [tab, setTab] = useState<"talk" | "room">("talk");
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
  const extra = live.filter((m) => !base.some((b) => b.id === m.id));
  // Messages and this room's calls on one timeline. Calls print as slips where they were posted.
  const items = useMemo<Item[]>(() => {
    const byId = new Map<string, Call>();
    for (const c of q.data?.calls ?? []) byId.set(c.id, c);
    for (const c of calls.data?.calls ?? []) byId.set(c.id, { ...byId.get(c.id), ...c });
    const out: Item[] = [...base, ...extra].map((m) => ({ k: "msg" as const, at: toMs(m.createdAt), m }));
    for (const c of byId.values()) out.push({ k: "call", at: toMs(c.postedAt), c });
    return out.sort((a, b) => a.at - b.at);
  }, [base, extra, q.data?.calls, calls.data?.calls]);
  useEffect(() => { const s = scroller.current; if (s) s.scrollTop = s.scrollHeight; }, [items.length]);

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
    return (
      <div className="wrap room-err">
        {nf ? <Empty title="This Gang doesn't exist." code="Not found" action={<Link className="btn btn-sm" href="/gangs">All Gangs</Link>}>It may have been removed, or the link is wrong.</Empty>
          : <Offline what="API offline">This room loads from the Squawk API, which is unreachable right now. <button className="linkbtn" onClick={() => void q.refetch()}>Retry</button></Offline>}
      </div>
    );
  }

  const g = q.data?.gang;
  const handleOf = (m: Message) => (m.author.handle ? `@${m.author.handle}` : short(m.author.address) || "unknown");
  const mine = (m: Message) => !!m.author.address && !!me.data?.address && m.author.address.toLowerCase() === me.data.address.toLowerCase();
  const openCalls = (calls.data?.calls ?? []).filter((c) => toMs(c.windowEnds) > Date.now()).length;
  return (
    <div className="wrap room" data-tab={tab}>
      <header className="room-head">
        <div className="room-id">
          <p className="head-k"><span className="head-ch">Section 04</span><span className="kicker">Gang · {g?.visibility?.toLowerCase() ?? "room"}</span></p>
          <h1 className="head-t">{g ? g.name : <><Skel w={260} h={56} /><span className="sr-only">Loading room</span></>}</h1>
        </div>
        <dl className="figs figs-room">
          <div><dt>Here now</dt><dd>{presence ?? "—"}</dd></div>
          <div><dt>Members</dt><dd>{g ? fmtInt(g.memberCount) : "—"}</dd></div>
          <div><dt>Lines</dt><dd>{g ? fmtInt(g.messageCount + extra.length) : "—"}</dd></div>
          <div><dt>Open calls</dt><dd>{calls.data ? openCalls : "—"}</dd></div>
        </dl>
        <div className="room-act">
          <Wire />
          {me.data && !isMember && q.data && <button className="btn btn-primary btn-sm" onClick={() => void join()}>Join room</button>}
        </div>
      </header>

      <div className="tabs room-tabs" role="tablist" aria-label="Room view">
        <button role="tab" aria-selected={tab === "talk"} className={tab === "talk" ? "on" : ""} onClick={() => setTab("talk")}>Conversation</button>
        <button role="tab" aria-selected={tab === "room"} className={tab === "room" ? "on" : ""} onClick={() => setTab("room")}>Rooms &amp; members</button>
      </div>

      <div className="room-g">
        <nav className="room-nav" aria-label="Other rooms">
          <h2 className="lbl">Rooms</h2>
          <GangList activeId={id} dense />
          <Link href="/gangs/new" className="xlink room-new">Open a room</Link>
        </nav>

        <section className="convo" aria-labelledby="convo-h">
          <h2 id="convo-h" className="sr-only">Conversation</h2>
          <div className="convo-scroll" ref={scroller} aria-live="polite" tabIndex={0}>
            {q.isLoading ? Array.from({ length: 4 }, (_, i) => <div key={i} className="msg"><Skel w={120} h={12} /><Skel w="70%" h={16} /></div>)
              : items.length === 0 ? <div className="convo-empty"><p className="empty-t">A quiet room.</p><p>Say something to start the conversation. When a member trades and posts it, the call prints here.</p></div>
              : items.map((it, i) => {
                if (it.k === "call") return <div key={`c${it.c.id}`} className="convo-call"><TradeCard call={it.c} /></div>;
                const m = it.m;
                if (m.kind === "system") return <p key={m.id} className="msg-sys" role="note"><span>{m.body}</span> <time className="mono">{hm(m.createdAt)}</time></p>;
                const prev = items[i - 1];
                const cont = prev && prev.k === "msg" && prev.m.kind === "chat" && prev.m.author.address === m.author.address && it.at - prev.at < 5 * 60_000;
                return (
                  <div key={m.id} className={`msg ${mine(m) ? "msg-me" : ""} ${cont ? "msg-cont" : ""}`}>
                    {!cont && <p className="msg-h"><b>{handleOf(m)}</b><time className="mono">{hm(m.createdAt)}</time></p>}
                    <p className="msg-b">{m.body}</p>
                  </div>
                );
              })}
          </div>
          <footer className="convo-f">
            {err && <p className="note bad" role="alert">{err}</p>}
            {!isConnected ? (
              <p className="convo-gate">Connect a wallet from the masthead to talk in this room.</p>
            ) : !me.data ? (
              <button className="btn btn-primary" onClick={() => void signIn()} disabled={busy || me.isError}>{me.isError ? "Sign-in unavailable: API offline" : busy ? "Check your wallet…" : "Sign in with wallet to talk"}</button>
            ) : (
              <form className="composer" onSubmit={send}>
                <label htmlFor="tx-in" className="sr-only">Message to the room</label>
                <input id="tx-in" className="composer-in" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write to the room" maxLength={500} autoComplete="off" />
                <span className="composer-n mono" aria-hidden="true">{text.length}/500</span>
                <button className="btn btn-primary btn-sm" disabled={!text.trim() || sending}>{sending ? "Sending" : "Send"}</button>
              </form>
            )}
            <p className="convo-scam">Squawk never DMs you. Nobody here needs your seed phrase.</p>
          </footer>
        </section>

        <aside className="room-side" aria-label="Members">
          <h2 className="lbl">Members <span className="mono">{q.data?.members.length ?? ""}</span></h2>
          {q.isLoading ? <Skel w="60%" /> : (q.data?.members ?? []).length === 0 ? <p className="t-muted">No members yet.</p> : (
            <ul className="mem">{q.data!.members.slice(0, 40).map((m) => <li key={m.address}><span className="mono">{m.handle ? `@${m.handle}` : short(m.address)}</span><span className={m.role === "OWNER" ? "mem-own" : "t-muted"}>{m.role.toLowerCase()}</span></li>)}</ul>
          )}
          <div className="room-rules">
            <h2 className="lbl">House rules</h2>
            <p>Calls come only from fills on the ledger; chat can&apos;t fake one. Seed-phrase requests, &quot;send me&quot; pitches and unknown links are filtered.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
