"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAccount } from "wagmi";
import { post, type Gang } from "@/lib/api";
import { useMe, useSiwe } from "@/lib/auth";
import { audio } from "@/lib/audio";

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
    <form className="panel" style={{ maxWidth: 520, display: "grid", gap: 16 }} onSubmit={submit} noValidate>
      <label className="field">
        <span>Gang name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="night desk" maxLength={40} aria-invalid={!!err} />
      </label>
      <div className="setrow" style={{ minHeight: 0, padding: 0, borderBottom: 0 }}>
        <span><b>Public</b><small>Invite-only rooms come with $SQUAWK tiers later.</small></span>
        <span className="badge badge-pink">PUBLIC</span>
      </div>
      {err && <div className="note bad" role="alert">{err}</div>}
      {me.isError ? (
        <div className="note bad">The API is unreachable, so rooms can&apos;t be created right now.</div>
      ) : !isConnected ? (
        <div className="note info">Connect a wallet from the top bar, then sign in to create a room.</div>
      ) : !signedIn ? (
        <button type="button" className="cta" onClick={() => void signIn()} disabled={busy}>{busy ? "Check your wallet…" : "Sign in with wallet"}</button>
      ) : (
        <button className="cta" disabled={!valid || pending}>{pending ? "Opening the room…" : "Open the room"}</button>
      )}
      {siweErr && <div className="note bad">{siweErr}</div>}
      <p className="muted-sm" style={{ margin: 0 }}>Rooms are moderated. Seed-phrase requests, &quot;send me&quot; pitches and unknown links are filtered server-side. There are no DMs on Squawk.</p>
    </form>
  );
}
