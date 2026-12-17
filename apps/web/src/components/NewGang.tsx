"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAccount } from "wagmi";
import { post, type Gang } from "@/lib/api";
import { useMe, useSiwe } from "@/lib/auth";
import { audio } from "@/lib/audio";
import { Lbl } from "./hw";

export function NewGang() {
  const router = useRouter();
  const { isConnected } = useAccount();
  const me = useMe();
  const { signIn, busy, error: siweErr } = useSiwe();
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const valid = name.trim().length >= 3 && name.trim().length <= 40;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) { setErr("Use 3 to 40 characters."); return; }
    setPending(true); setErr(null);
    try {
      const res = await post<Gang | { gang: Gang }>("/v1/gangs", { name: name.trim(), visibility: "PUBLIC" });
      const g = "gang" in res ? res.gang : res;
      audio.play("chime");
      router.push(`/gangs/${g.id}`);
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally { setPending(false); }
  }

  const signedIn = !!me.data;
  return (
    <form className="newg" onSubmit={submit} noValidate>
      <div className="newg-name">
        <label htmlFor="gname"><Lbl>Room name</Lbl></label>
        <input id="gname" className="newg-in" value={name} onChange={(e) => setName(e.target.value)} placeholder="night desk" maxLength={40} aria-invalid={!!err} aria-describedby="gname-n" autoComplete="off" />
        <div className="newg-meta mono" id="gname-n"><span>{name.trim().length}/40 · 3 minimum</span><span>VISIBILITY · PUBLIC</span></div>
      </div>
      <div className="newg-act">
        {err && <p className="note bad" role="alert">{err}</p>}
        {me.isError ? (
          <p className="note bad">The API is unreachable, so rooms can&apos;t be opened right now.</p>
        ) : !isConnected ? (
          <p className="note info">Connect a wallet from the top bar, then sign in to open a room.</p>
        ) : !signedIn ? (
          <button type="button" className="key key-pink key-lg" onClick={() => void signIn()} disabled={busy}>{busy ? "Check your wallet…" : "Sign in with wallet"}</button>
        ) : (
          <button className="key key-pink key-lg" disabled={!valid || pending}>{pending ? "Opening the room…" : "Open the room"}</button>
        )}
        {siweErr && <p className="note bad">{siweErr}</p>}
        <p className="muted-sm">Invite-only rooms come with $SQUAWK tiers later. Rooms are moderated: seed-phrase requests, &quot;send me&quot; pitches and unknown links are filtered server-side. There are no DMs on Squawk.</p>
      </div>
    </form>
  );
}
