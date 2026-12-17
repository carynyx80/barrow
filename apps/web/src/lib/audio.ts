// Procedural Web Audio cues (§18.3). No audio files. Nothing plays before the Enter gesture.
type Cue = "crackle" | "chime" | "copy" | "fade" | "tick" | "clack" | "warn" | "live";

const MUTE_KEY = "sq_muted";
const ENTER_KEY = "sq_entered";

class Engine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  speaker: AudioNode | null = null;
  muted = false;
  masterGain = 0.6;
  analyser: AnalyserNode | null = null;
  private listeners = new Set<() => void>();

  init(masterGain: number, startMuted: boolean) {
    this.masterGain = masterGain;
    if (typeof window === "undefined") return;
    const stored = localStorage.getItem(MUTE_KEY);
    this.muted = stored === null ? startMuted : stored === "1";
    // After a reload inside a session that already entered, the next gesture re-opens audio.
    if (sessionStorage.getItem(ENTER_KEY) === "1") {
      const once = () => { this.unlock(); window.removeEventListener("pointerdown", once); window.removeEventListener("keydown", once); };
      window.addEventListener("pointerdown", once);
      window.addEventListener("keydown", once);
    }
  }

  get entered() { return typeof window !== "undefined" && sessionStorage.getItem(ENTER_KEY) === "1"; }

  unlock() {
    if (typeof window === "undefined") return;
    sessionStorage.setItem(ENTER_KEY, "1");
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterGain;
    // "speaker" chain: bandpass 1.2k Q0.8 → soft waveshaper → highshelf −6 dB
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1200; bp.Q.value = 0.8;
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = (i / (curve.length - 1)) * 2 - 1; curve[i] = Math.tanh(1.8 * x); }
    ws.curve = curve;
    const hs = ctx.createBiquadFilter(); hs.type = "highshelf"; hs.frequency.value = 3000; hs.gain.value = -6;
    const an = ctx.createAnalyser(); an.fftSize = 256;
    bp.connect(ws); ws.connect(hs); hs.connect(master); master.connect(an); an.connect(ctx.destination);
    this.ctx = ctx; this.master = master; this.speaker = bp; this.analyser = an;
  }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem(MUTE_KEY, m ? "1" : "0");
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.masterGain, this.ctx.currentTime, 0.02);
    this.listeners.forEach((l) => l());
  }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  private ok() {
    if (!this.ctx || !this.master || this.muted) return false;
    if (typeof document !== "undefined" && document.hidden) return false;
    return true;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, at: number, gain = 0.35, viaSpeaker = true) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type;
    const g = ctx.createGain();
    o.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(viaSpeaker ? this.speaker! : this.master!);
    o.start(at); o.stop(at + dur + 0.02);
  }

  private noise(dur: number, at: number, freq: number, gain = 0.4, q = 1) {
    const ctx = this.ctx!;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(this.master!);
    src.start(at);
  }

  play(cue: Cue) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime + 0.01;
    switch (cue) {
      case "crackle": this.noise(0.12, t, 2500, 0.5); break;
      case "chime": this.tone("square", 740, 740, 0.09, t, 0.22); this.tone("square", 554, 554, 0.09, t + 0.1, 0.22); break;
      case "copy": this.tone("triangle", 520, 880, 0.07, t, 0.3, false); break;
      case "fade": this.tone("triangle", 880, 440, 0.07, t, 0.3, false); break;
      case "tick": this.tone("sine", 1000, 1000, 0.015, t, 0.125, false); break;
      case "clack": this.noise(0.04, t, 1800, 0.45, 2); this.tone("sine", 90, 90, 0.12, t, 0.5, false); break;
      case "warn": for (let i = 0; i < 3; i++) this.tone("sine", 160, 160, 0.12, t + i * 0.2, 0.45, false); break;
      case "live": this.tone("sine", 70, 50, 0.18, t, 0.6, false); this.noise(0.12, t + 0.05, 2500, 0.35); break;
    }
  }
}

export const audio = new Engine();
export type { Cue };
