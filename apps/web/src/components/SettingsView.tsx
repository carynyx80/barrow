"use client";
import { audio, type Cue } from "@/lib/audio";
import { usePrefs, type MotionPref } from "@/lib/prefs";
import { PageHead, Section } from "./ui";

function Toggle({ on, set, label }: { on: boolean; set(v: boolean): void; label: string }) {
  return <span className="switch"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} aria-label={label} /><span /></span>;
}

export function SettingsView() {
  const p = usePrefs();
  const test = (c: Cue) => { audio.unlock(); audio.play(c); };
  return (
    <>
      <PageHead kicker="Desk" title="Settings" sub="Stored in this browser only." />
      <div className="g2" style={{ alignItems: "start" }}>
        <Section title="Sound">
          <div className="panel-2">
            <label className="setrow"><span><b>Sound</b><small>All cues are synthesized live. No audio files.</small></span><Toggle on={!p.muted} set={(v) => { audio.unlock(); p.setMuted(!v); }} label="Sound" /></label>
            <label className="setrow"><span><b>Start muted</b><small>Stay silent after entering until you turn sound on.</small></span><Toggle on={p.startMuted} set={p.setStartMuted} label="Start muted" /></label>
            <label className="setrow"><span><b>Chat sounds</b><small>A soft tick on new messages in your room.</small></span><Toggle on={p.chatSounds} set={p.setChatSounds} label="Chat sounds" /></label>
            <label className="setrow"><span><b>Call sounds</b><small>Chime on new calls, countdown ticks in the last 10 s.</small></span><Toggle on={p.callSounds} set={p.setCallSounds} label="Call sounds" /></label>
            <div className="setrow"><span><b>Test the cues</b><small>Through the squawk-box speaker chain.</small></span>
              <span className="badges">{(["chime", "copy", "fade", "clack", "crackle"] as Cue[]).map((c) => <button key={c} className="mini" onClick={() => test(c)}>{c}</button>)}</span>
            </div>
          </div>
        </Section>
        <Section title="Motion & look">
          <div className="panel-2">
            <div className="setrow"><span><b>Motion</b><small>System follows your OS reduced-motion setting.</small></span>
              <div className="seg" role="group" aria-label="Motion">{(["system", "reduced", "full"] as MotionPref[]).map((m) => <button key={m} className={p.motion === m ? "on" : ""} onClick={() => p.setMotion(m)}>{m}</button>)}</div>
            </div>
            <div className="setrow"><span><b>Look</b><small>Terminal is always on for Proof and Docs.</small></span>
              <div className="seg" role="group" aria-label="Look"><button className={p.mode === "floor" ? "on" : ""} onClick={() => p.setMode("floor")}>Floor</button><button className={p.mode === "terminal" ? "on" : ""} onClick={() => p.setMode("terminal")}>Terminal</button></div>
            </div>
            <div className="setrow"><span><b>Sidebar</b><small>Toggle any time with the [ key.</small></span><Toggle on={!p.collapsed} set={(v) => p.setCollapsed(!v)} label="Expanded sidebar" /></div>
            <div className="setrow"><span><b>Intro</b><small>Plays once per session.</small></span><button className="btn btn-pink" onClick={() => { sessionStorage.removeItem("sq_intro"); document.documentElement.classList.remove("intro-seen"); window.location.href = "/"; }}>Replay intro</button></div>
          </div>
        </Section>
      </div>
      <Section title="Voice & data">
        <div className="panel-2">
          <div className="setrow"><span><b>Voice orders</b><small>Your browser turns speech into text; the API parses it into a ticket. Audio is never stored. Orders always need your wallet signature.</small></span></div>
          <div className="setrow"><span><b>Delete my data</b><small>Chat messages and voice transcripts tied to your wallet can be deleted once you&apos;re signed in. Transcripts expire after 7 days regardless.</small></span><button className="btn" disabled>Sign in first</button></div>
          <div className="setrow"><span><b>Where you are</b><small>Perps and streams may be unavailable in some countries. The final list is set after legal review.</small></span></div>
        </div>
      </Section>
    </>
  );
}
