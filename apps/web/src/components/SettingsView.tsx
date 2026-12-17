"use client";
import { audio, type Cue } from "@/lib/audio";
import { usePrefs, type MotionPref } from "@/lib/prefs";
import { PageHead, Section } from "./ui";

function Toggle({ on, set, label }: { on: boolean; set(v: boolean): void; label: string }) {
  return <span className="sw"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} aria-label={label} /><span aria-hidden="true" /></span>;
}

export function SettingsView() {
  const p = usePrefs();
  const test = (c: Cue) => { audio.unlock(); audio.play(c); };
  return (
    <>
      <PageHead ch="—" kicker="Desk" title="Setup" sub="Stored in this browser only. Nothing here leaves the machine." />
      <div className="setstrip" role="group" aria-label="Current setup">
        {([
          ["Sound", !p.muted, p.muted ? "muted" : "on"],
          ["Chat", p.chatSounds, p.chatSounds ? "on" : "off"],
          ["Calls", p.callSounds, p.callSounds ? "on" : "off"],
          ["Motion", p.motion !== "reduced", p.motion],
          ["Look", p.mode === "floor", p.mode],
          ["Rack", !p.collapsed, p.collapsed ? "folded" : "open"],
        ] as [string, boolean, string][]).map(([k, on, v]) => (
          <div key={k} className={`ss ${on ? "on" : ""}`}><i aria-hidden="true" /><span className="lbl">{k}</span><span className="mono">{v}</span></div>
        ))}
      </div>
      <div className="pg-g">
        <Section n="A" title="Sound">
          <label className="setrow"><span><b>Sound</b><small>All cues are synthesized live. No audio files.</small></span><Toggle on={!p.muted} set={(v) => { audio.unlock(); p.setMuted(!v); }} label="Sound" /></label>
          <label className="setrow"><span><b>Start muted</b><small>Stay silent after entering until you turn sound on.</small></span><Toggle on={p.startMuted} set={p.setStartMuted} label="Start muted" /></label>
          <label className="setrow"><span><b>Chat sounds</b><small>A soft tick on new lines in your room.</small></span><Toggle on={p.chatSounds} set={p.setChatSounds} label="Chat sounds" /></label>
          <label className="setrow"><span><b>Call sounds</b><small>Chime on new calls, countdown ticks in the last 10 s.</small></span><Toggle on={p.callSounds} set={p.setCallSounds} label="Call sounds" /></label>
          <div className="setrow"><span><b>Test the cues</b><small>Through the squawk-box speaker chain.</small></span>
            <span className="cues-test pads">{(["chime", "copy", "fade", "clack", "crackle"] as Cue[]).map((c, i) => <button key={c} className="pad" onClick={() => test(c)}><span className="mono">{String(i + 1).padStart(2, "0")}</span>{c}</button>)}</span>
          </div>
        </Section>
        <Section n="B" title="Motion & look">
          <div className="setrow"><span><b>Motion</b><small>System follows your OS reduced-motion setting.</small></span>
            <div className="seg" role="group" aria-label="Motion">{(["system", "reduced", "full"] as MotionPref[]).map((m) => <button key={m} className={p.motion === m ? "on" : ""} aria-pressed={p.motion === m} onClick={() => p.setMotion(m)}>{m}</button>)}</div>
          </div>
          <div className="setrow"><span><b>Look</b><small>Terminal sets every page in mono. Proof always uses it.</small></span>
            <div className="seg" role="group" aria-label="Look"><button className={p.mode === "floor" ? "on" : ""} aria-pressed={p.mode === "floor"} onClick={() => p.setMode("floor")}>Floor</button><button className={p.mode === "terminal" ? "on" : ""} aria-pressed={p.mode === "terminal"} onClick={() => p.setMode("terminal")}>Terminal</button></div>
          </div>
          <div className="setrow"><span><b>Channel rack</b><small>Fold it to numbers any time with the [ key. Keys 1–0 tune channels.</small></span><Toggle on={!p.collapsed} set={(v) => p.setCollapsed(!v)} label="Expanded channel rack" /></div>
          <div className="setrow"><span><b>Intro</b><small>Plays once per session.</small></span><button className="key key-pink key-sm" onClick={() => { sessionStorage.removeItem("sq_intro"); document.documentElement.classList.remove("intro-seen"); window.location.href = "/"; }}>Replay intro</button></div>
        </Section>
      </div>
      <Section n="C" title="Voice & data">
        <div className="setrow"><span><b>Voice orders</b><small>Your browser turns speech into text; the API parses it into a ticket. Audio is never stored. Orders from voice always land on the ticket for you to confirm.</small></span></div>
        <div className="setrow"><span><b>Delete my data</b><small>Chat messages and voice transcripts tied to your wallet can be deleted once you&apos;re signed in. Transcripts expire after 7 days regardless.</small></span><button className="key key-ghost key-sm" disabled>Sign in first</button></div>
        <div className="setrow"><span><b>Desk admin</b><small>Withdrawal review for the company wallet. Locked for every other wallet.</small></span><a className="key key-ghost key-sm" href="/admin">Open</a></div>
        <div className="setrow"><span><b>Where you are</b><small>Perps and streams may be unavailable in some countries. The final list is set after legal review.</small></span></div>
      </Section>
    </>
  );
}
