/** In-memory pub/sub for WebSocket fan-out (single process). */
import type { WebSocket } from "ws";

export interface Client {
  id: number;
  socket: WebSocket;
  address: string | null;
  gangs: Set<string>;
  alive: boolean;
}

const clients = new Set<Client>();
const rooms = new Map<string, Set<Client>>();
let seq = 0;

export const hub = {
  add(socket: WebSocket, address: string | null): Client {
    const c: Client = { id: ++seq, socket, address, gangs: new Set(), alive: true };
    clients.add(c);
    return c;
  },
  remove(c: Client) {
    clients.delete(c);
    for (const g of c.gangs) {
      rooms.get(g)?.delete(c);
      if (rooms.get(g)?.size === 0) rooms.delete(g);
      this.presence(g);
    }
    c.gangs.clear();
  },
  join(c: Client, gangId: string) {
    if (c.gangs.has(gangId)) return;
    c.gangs.add(gangId);
    let r = rooms.get(gangId);
    if (!r) rooms.set(gangId, (r = new Set()));
    r.add(c);
    this.presence(gangId);
  },
  leave(c: Client, gangId: string) {
    if (!c.gangs.delete(gangId)) return;
    rooms.get(gangId)?.delete(c);
    if (rooms.get(gangId)?.size === 0) rooms.delete(gangId);
    this.presence(gangId);
  },
  count(gangId: string): number {
    return rooms.get(gangId)?.size ?? 0;
  },
  presence(gangId: string) {
    this.toRoom(gangId, { t: "presence", gangId, count: this.count(gangId) });
  },
  toRoom(gangId: string, payload: unknown) {
    const r = rooms.get(gangId);
    if (!r) return;
    const data = JSON.stringify(payload);
    for (const c of r) send(c, data);
  },
  /** Owner-only events (positions, balances, deposits): every socket signed in as this address. */
  toAddress(address: string, payload: unknown) {
    const a = address.toLowerCase();
    const data = JSON.stringify(payload);
    for (const c of clients) if (c.address === a) send(c, data);
  },
  toAll(payload: unknown) {
    const data = JSON.stringify(payload);
    for (const c of clients) send(c, data);
  },
  all: () => clients,
  size: () => clients.size,
};

export function send(c: Client, data: string | object) {
  if (c.socket.readyState !== 1) return;
  try {
    c.socket.send(typeof data === "string" ? data : JSON.stringify(data));
  } catch {
    /* socket closing */
  }
}
