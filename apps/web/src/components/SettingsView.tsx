"use client";
import { audio, type Cue } from "@/lib/audio";
import { usePrefs, type MotionPref } from "@/lib/prefs";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { del } from "@/lib/api";
import { isCompany, useCompanyWallet } from "@/lib/account";
import { useSignedIn } from "@/lib/auth";
import { SignInKey } from "./SignInKey";
import { PageHead, Section } from "./ui";

function DeleteMessages() {
  const { signedIn } = useSignedIn();
  const [armed, setArmed] = useState(false);
  const m = useMutation({ mutationFn: () => del<{ deleted: number }>("/v1/me/messages"), onSettled: () => setArmed(false) });
  if (!signedIn) return <SignInKey label="Sign in to delete" />;
  if (m.isSuccess) return <span className="t-muted" role="status">{m.data.deleted === 1 ? "1 message deleted" : `${m.data.deleted} messages deleted`}</span>;
  return (
    <span className="btnrow">
      {armed
        ? <><button className="btn btn-sm" disabled={m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Deleting…" : "Yes, delete all"}</button><button className="btn btn-sm" onClick={() => setArmed(false)}>Keep</button></>
        : <button className="btn btn-sm" onClick={() => setArmed(true)}>Delete my messages</button>}
      {m.error && <span className="note bad" role="alert">{(m.error as Error).message}</span>}
    </span>
  );
}

function Toggle({ on, set, label }: { on: boolean; set(v: boolean): void; label: string }) {
  return (
    <label className="toggle toggle-only">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} aria-label={label} />
      <span className="toggle-box" aria-hidden="true" />
      <span className="toggle-t" aria-hidden="true">{on ? "On" : "Off"}</span>
    </label>
  );
}

function Row({ t, d, children }: { t: string; d: string; children?: React.ReactNode }) {
  return (
    <div className="setrow">
      <div><b>{t}</b><p>{d}</p></div>
      {children && <div className="setrow-c">{children}</div>}
    </div>
  );
}

export function SettingsView() {
  const { signedIn, address } = useSignedIn();
  const wallet = useCompanyWallet();
  const admin = signedIn && isCompany(address, wallet);
  const p = usePrefs();
  const test = (c: Cue) => { audio.unlock(); audio.play(c); };
  return (
    <div className="wrap">
      <PageHead kicker="Preferences" title="Settings" sub="Stored in this browser only. Nothing here leaves the machine." />
      <div className="cols cols-6-6">
        <Section n="1" title="Sound" id="snd-h">
          <Row t="Sound" d="All cues are synthesized live in the browser. No audio files."><Toggle on={!p.muted} set={(v) => { audio.unlock(); p.setMuted(!v); }} label="Sound" /></Row>
          <Row t="Start muted" d="Stay silent on a new visit until you turn sound on."><Toggle on={p.startMuted} set={p.setStartMuted} label="Start muted" /></Row>
          <Row t="Chat sounds" d="A soft tick on new lines in your room."><Toggle on={p.chatSounds} set={p.setChatSounds} label="Chat sounds" /></Row>
          <Row t="Call sounds" d="A chime on new calls and ticks in the last 10 s of a window."><Toggle on={p.callSounds} set={p.setCallSounds} label="Call sounds" /></Row>
          <Row t="Test the cues" d="Plays each cue once.">
            <span className="btnrow">{(["chime", "copy", "fade", "clack", "crackle"] as Cue[]).map((c) => <button key={c} className="btn btn-sm" onClick={() => test(c)}>{c}</button>)}</span>
          </Row>
        </Section>
        <Section n="2" title="Display" id="disp-h">
          <Row t="Motion" d="Barrow has almost none: price changes get a brief underlay and the copy window bar empties. System follows your reduced-motion setting.">
            <div className="seg" role="group" aria-label="Motion">{(["system", "reduced", "full"] as MotionPref[]).map((m) => <button key={m} className={p.motion === m ? "on" : ""} aria-pressed={p.motion === m} onClick={() => p.setMotion(m)}>{m}</button>)}</div>
          </Row>
          <Row t="Keyboard" d="Keys 1 to 9 and 0 jump to the sections in the masthead. Press / to type an order, hold Space to say one." />
        </Section>
      </div>
      <Section n="3" title="Voice & data" id="data-h">
        <Row t="Voice orders" d="Your browser turns speech into text and Barrow reads it into a ticket. Neither the audio nor the text is stored. Orders from voice always land on the ticket for you to confirm." />
        <Row t="Delete my messages" d="Removes every chat line you have written in any Gang. Call cards stay, because they are records of real trades. This can't be undone."><DeleteMessages /></Row>
        {admin && <Row t="Desk admin" d="Withdrawal review for the company wallet."><a className="btn btn-sm" href="/admin">Open</a></Row>}
        <Row t="Where you are" d="Perps, copy trading and streams may be restricted where you live. Don't use them where they aren't allowed." />
      </Section>
    </div>
  );
}
