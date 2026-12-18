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
  const steps: [string, boolean][] = [
    ["Connect a wallet", isConnected],
    ["Sign in with that wallet", signedIn],
    ["Name the room, 3 to 40 characters", valid],
    ["Open it. You own it and earn its copy fees", false],
  ];
  return (
    <form className="cols cols-7-5 newg" onSubmit={submit} noValidate>
      <div className="newg-name">
        <label htmlFor="gname" className="tf-n">Room name</label>
        <input id="gname" className="newg-in" value={name} onChange={(e) => setName(e.target.value)} placeholder="Night desk" maxLength={40} aria-invalid={!!err} aria-describedby="gname-n" autoComplete="off" />
        <p className="newg-meta" id="gname-n"><span className="mono">{name.trim().length}/40</span> · 3 characters minimum · public room</p>
        <p className="body-s">Invite-only rooms come with $SQUAWK tiers later. Rooms are moderated: seed-phrase requests, &quot;send me&quot; pitches and unknown links are filtered server-side. There are no DMs on Squawk.</p>
      </div>
      <div className="newg-act">
        <h2 className="lbl">Four steps</h2>
        <ol className="newg-steps">
          {steps.map(([t, done]) => <li key={t} className={done ? "done" : ""}><span className="newg-chk" aria-hidden="true">{done ? "✓" : ""}</span>{t}{done && <span className="sr-only"> (done)</span>}</li>)}
        </ol>
        {err && <p className="note bad" role="alert">{err}</p>}
        {me.isError ? (
          <p className="note bad">The API is unreachable, so rooms can&apos;t be opened right now.</p>
        ) : !isConnected ? (
          <p className="note info">Connect a wallet from the masthead, then sign in to open a room.</p>
        ) : !signedIn ? (
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void signIn()} disabled={busy}>{busy ? "Check your wallet…" : "Sign in with wallet"}</button>
        ) : (
          <button className="btn btn-primary btn-lg btn-block" disabled={!valid || pending}>{pending ? "Opening the room…" : "Open the room"}</button>
        )}
        {siweErr && <p className="note bad">{siweErr}</p>}
      </div>
    </form>
  );
}
