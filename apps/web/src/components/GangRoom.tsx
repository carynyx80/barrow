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
import { short, toMs } from "@/lib/format";
import { CallsFeed } from "./CallsFeed";
import { GangList } from "./Gangs";
import { Lbl, Tally } from "./hw";
import { Empty, Offline, Skel } from "./ui";

const hms = (t: number | string) => {
  const ms = toMs(t);
  if (!Number.isFinite(ms)) return "--:--:--";
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
};

/** Teleprinter type-on for lines that arrive live. Reduced motion prints the line whole. */
function TypeOn({ text }: { text: string }) {
  const { reduced } = usePrefs();
  const [n, setN] = useState(reduced ? text.length : 0);
  useEffect(() => {
    if (reduced) { setN(text.length); return; }
    let raf = 0; const t0 = performance.now();
    const per = Math.max(6, Math.min(22, 700 / Math.max(1, text.length)));
    const step = (now: number) => { const k = Math.min(text.length, Math.floor((now - t0) / per)); setN(k); if (k < text.length) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text, reduced]);
  return <>{text.slice(0, n)}{n < text.length && <span className="caret" aria-hidden="true" />}</>;
}

export function GangRoom({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["gang", id], queryFn: () => api<GangDetail>(`/v1/gangs/${encodeURIComponent(id)}`), retry: 1 });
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
  const [tab, setTab] = useState<"log" | "cue">("log");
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
  const liveIds = new Set(live.map((m) => m.id));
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
    return (
      <div className="room-err">
        {nf ? <Empty title="This Gang doesn't exist" code="NO CARRIER" action={<Link className="key key-ghost key-sm" href="/gangs">All Gangs</Link>}>It may have been removed, or the link is wrong.</Empty>
          : <Offline what="API offline">This room loads from the Squawk API, which is unreachable right now. <button className="linkbtn" onClick={() => void q.refetch()}>Retry</button></Offline>}
      </div>
    );
  }

  const g = q.data?.gang;
  const handleOf = (m: Message) => (m.author.handle ? `@${m.author.handle}` : short(m.author.address) || "unknown");
  return (
    <div className="room" data-tab={tab}>
      <header className="room-head">
        <div className="room-id">
          <div className="phead-k"><span className="phead-ch mono">CH 04</span><span className="lbl">Gang · {g?.visibility?.toLowerCase() ?? "room"}</span></div>
          <h1>{g ? g.name : <><Skel w={260} h={56} /><span className="sr-only">Loading room</span></>}</h1>
        </div>
        <dl className="room-stats">
          <div><dt><Lbl>Here now</Lbl></dt><dd className="mono">{presence ?? "—"}</dd></div>
          <div><dt><Lbl>Members</Lbl></dt><dd className="mono">{g ? g.memberCount : "—"}</dd></div>
          <div><dt><Lbl>Lines</Lbl></dt><dd className="mono">{g ? g.messageCount + live.filter((m) => !base.some((b) => b.id === m.id)).length : "—"}</dd></div>
        </dl>
        <div className="room-act">
          <span title={ws.status === "open" ? "Live updates connected" : "Live updates disconnected; reconnecting"}>
            <Tally on={ws.status === "open"} label={ws.status === "open" ? "LIVE" : ws.status === "connecting" ? "TUNING" : "OFF AIR"} />
          </span>
          {me.data && !isMember && q.data && <button className="key key-pink key-sm" onClick={() => void join()}>Join room</button>}
        </div>
      </header>

      <div className="room-tabs" role="tablist" aria-label="Room view">
        <button role="tab" aria-selected={tab === "log"} className={tab === "log" ? "on" : ""} onClick={() => setTab("log")}>Log</button>
        <button role="tab" aria-selected={tab === "cue"} className={tab === "cue" ? "on" : ""} onClick={() => setTab("cue")}>Cue &amp; members</button>
      </div>

      <div className="room-g">
        <nav className="room-dial" aria-label="Other rooms">
          <Lbl as="h2" className="room-dial-h">Dial</Lbl>
          <GangList activeId={id} dense />
          <Link href="/gangs/new" className="room-new mono">+ Open a room</Link>
        </nav>

        <section className="log" aria-label="Room log">
          <div className="log-h mono" aria-hidden="true"><span>TIME</span><span>HANDLE</span><span>LINE</span></div>
          <div className="log-scroll" ref={scroller} aria-live="polite">
            {q.isLoading ? Array.from({ length: 5 }, (_, i) => <div key={i} className="ln"><Skel w={56} h={10} /><Skel w={90} h={10} /><Skel w="70%" h={12} /></div>)
              : msgs.length === 0 ? <div className="log-empty"><span className="mono">CARRIER ONLY</span><p>Quiet room. Say something to open the floor.</p></div>
              : [<div key="tape-start" className="tape-start mono" aria-hidden="true"><span>TAPE START</span></div>, ...msgs.map((m) => m.kind === "system" ? (
                <div key={m.id} className="ln ln-sys" role="note">
                  <time className="mono">{hms(m.createdAt)}</time><span className="mono">SYS</span>
                  <p>{liveIds.has(m.id) ? <TypeOn text={m.body} /> : m.body}</p>
                </div>
              ) : (
                <div key={m.id} className={`ln ${m.author.address && me.data?.address && m.author.address.toLowerCase() === me.data.address.toLowerCase() ? "ln-me" : ""}`}>
                  <time className="mono">{hms(m.createdAt)}</time>
                  <span className="ln-who mono">{handleOf(m)}</span>
                  <p>{liveIds.has(m.id) ? <TypeOn text={m.body} /> : m.body}</p>
                </div>
              ))]}
            {!q.isLoading && <div className="ln-tail mono" aria-hidden="true"><span className="caret" />{ws.status === "open" ? "LISTENING" : "RECONNECTING"}</div>}
          </div>
          <footer className="log-f">
            {err && <p className="note bad" role="alert">{err}</p>}
            {!isConnected ? (
              <p className="log-gate mono"><span className="eqtag">TX LOCKED</span> Connect a wallet from the top bar to talk in this room.</p>
            ) : !me.data ? (
              <button className="key key-pink" onClick={() => void signIn()} disabled={busy || me.isError}>{me.isError ? "Sign-in unavailable: API offline" : busy ? "Check your wallet…" : "Sign in with wallet to transmit"}</button>
            ) : (
              <form className="tx" onSubmit={send}>
                <label htmlFor="tx-in" className="tx-p mono"><i className={`tx-led ${text.trim() ? "on" : ""}`} aria-hidden="true" />TX</label>
                <input id="tx-in" className="tx-in" value={text} onChange={(e) => setText(e.target.value)} placeholder="Talk to the room" maxLength={500} autoComplete="off" />
                <span className="tx-n mono" aria-hidden="true">{text.length}/500</span>
                <button className="key key-pink key-sm" disabled={!text.trim() || sending}>{sending ? "Sending" : "Transmit"}</button>
              </form>
            )}
            <p className="log-scam mono">Squawk never DMs you. Nobody here needs your seed phrase.</p>
          </footer>
        </section>

        <aside className="room-side">
          <section aria-labelledby="cue-h">
            <div className="sect-h"><h2 id="cue-h"><span className="sect-n mono">B</span>Cue</h2><span className="sect-aside mono">Open calls in this room</span></div>
            <CallsFeed gangId={id} emptyText="When a member of this room trades, the call cuts in here with three minutes on the clock." />
          </section>
          <section aria-labelledby="mem-h" className="members">
            <div className="sect-h"><h2 id="mem-h"><span className="sect-n mono">C</span>Members</h2><span className="sect-aside mono">{q.data?.members.length ?? ""}</span></div>
            {q.isLoading ? <Skel w="60%" /> : (q.data?.members ?? []).length === 0 ? <p className="t-muted">No members yet.</p> : (
              <ul className="mem">{q.data!.members.slice(0, 30).map((m) => <li key={m.address}><span className="mono">{m.handle ? `@${m.handle}` : short(m.address)}</span><span className={`mono ${m.role === "OWNER" ? "t-pink" : "t-muted"}`}>{m.role.toLowerCase()}</span></li>)}</ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
