"use client";
import { audio, type Cue } from "@/lib/audio";
import { usePrefs, type MotionPref } from "@/lib/prefs";
import { PageHead, Section } from "./ui";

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
        <Row t="Voice orders" d="Your browser turns speech into text; the API parses it into a ticket. Audio is never stored. Orders from voice always land on the ticket for you to confirm." />
        <Row t="Delete my data" d="Self-serve deletion of chat messages tied to your wallet is not built yet. Voice transcripts expire after 7 days regardless."><button className="btn btn-sm" disabled>Not available yet</button></Row>
        <Row t="Desk admin" d="Withdrawal review for the company wallet. Locked for every other wallet."><a className="btn btn-sm" href="/admin">Open</a></Row>
        <Row t="Where you are" d="Perps and streams may be unavailable in some countries. The final list is set after legal review." />
      </Section>
    </div>
  );
}
