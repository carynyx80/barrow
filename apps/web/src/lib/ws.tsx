"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { runtime } from "./runtime";
import type { Call, Deposit, Message, Position } from "./api";

export type ServerEvent =
  | { t: "hello"; address: string | null }
  | { t: "msg"; message: Message }
  | { t: "presence"; gangId: string; count: number }
  | { t: "prices"; markets: { id: string; index: string | null; updatedAt: number | null; state: string }[] }
  | { t: "error"; code: string; message: string }
  | { t: "call"; call: Call }
  | { t: "call-update"; call: Call }
  | { t: "position"; position: Position }
  | { t: "balance"; balance: string; held: string }
  | { t: "deposit"; deposit: Deposit }
  | { t: "pong" };

export type WsStatus = "idle" | "connecting" | "open" | "closed" | "off";
interface WsApi {
  status: WsStatus;
  send(msg: object): boolean;
  subscribe(fn: (e: ServerEvent) => void): () => void;
  join(gangId: string): () => void;
  reconnect(): void;
}
const Ctx = createContext<WsApi | null>(null);

export function WsProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<WsStatus>("idle");
  const sock = useRef<WebSocket | null>(null);
  const subs = useRef(new Set<(e: ServerEvent) => void>());
  const rooms = useRef(new Map<string, number>());
  const retry = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  const connect = useRef<() => void | Promise<void>>(() => {});
  connect.current = async () => {
    const base = runtime().wsUrl;
    if (!base) { setStatus("off"); return; }
    try { sock.current?.close(); } catch { /* already closed */ }
    sock.current = null;
    setStatus("connecting");
    // The socket goes straight to the API host, where the session cookie is third-party. A 60-second ticket fetched
    // through the same-origin proxy carries the session instead (null when signed out).
    let url = base;
    try {
      const r = await fetch("/sq-api/v1/auth/ws-ticket", { credentials: "include", cache: "no-store" });
      if (r.ok) { const j = (await r.json()) as { ticket?: string }; if (j.ticket) url = `${base}${base.includes("?") ? "&" : "?"}ticket=${encodeURIComponent(j.ticket)}`; }
    } catch { /* connect anonymously */ }
    if (!alive.current) return;
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { setStatus("closed"); schedule(); return; }
    sock.current = ws;
    ws.onopen = () => {
      retry.current = 0;
      setStatus("open");
      rooms.current.forEach((_, g) => ws.send(JSON.stringify({ t: "join", gangId: g })));
    };
    ws.onmessage = (ev) => {
      let data: ServerEvent;
      try { data = JSON.parse(String(ev.data)); } catch { return; }
      subs.current.forEach((fn) => fn(data));
    };
    ws.onclose = () => { if (sock.current === ws) { setStatus("closed"); schedule(); } };
    ws.onerror = () => { /* onclose follows */ };
  };
  function schedule() {
    if (!alive.current) return;
    if (timer.current) clearTimeout(timer.current);
    const delay = Math.min(30_000, 1000 * 2 ** retry.current++);
    timer.current = setTimeout(() => void connect.current(), delay);
  }

  useEffect(() => {
    alive.current = true;
    void connect.current();
    const ping = setInterval(() => { if (sock.current?.readyState === 1) sock.current.send(JSON.stringify({ t: "ping" })); }, 25_000);
    return () => { alive.current = false; clearInterval(ping); if (timer.current) clearTimeout(timer.current); try { sock.current?.close(); } catch { /* closed */ } };
  }, []);

  const api = useMemo<WsApi>(() => ({
    status,
    send(msg) { if (sock.current?.readyState === 1) { sock.current.send(JSON.stringify(msg)); return true; } return false; },
    subscribe(fn) { subs.current.add(fn); return () => { subs.current.delete(fn); }; },
    join(gangId) {
      rooms.current.set(gangId, (rooms.current.get(gangId) ?? 0) + 1);
      if (sock.current?.readyState === 1) sock.current.send(JSON.stringify({ t: "join", gangId }));
      return () => {
        const n = (rooms.current.get(gangId) ?? 1) - 1;
        if (n <= 0) { rooms.current.delete(gangId); if (sock.current?.readyState === 1) sock.current.send(JSON.stringify({ t: "leave", gangId })); }
        else rooms.current.set(gangId, n);
      };
    },
    reconnect() { retry.current = 0; void connect.current(); },
  }), [status]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useWs() {
  const c = useContext(Ctx);
  if (!c) throw new Error("WsProvider missing");
  return c;
}

export function useWsEvent(fn: (e: ServerEvent) => void) {
  const { subscribe } = useWs();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}
