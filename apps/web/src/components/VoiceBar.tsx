"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { post, isOffline, type VoiceResult } from "@/lib/api";
import { audio } from "@/lib/audio";
import { marketById, markets } from "@squawk/config";
import { Icon } from "./Icon";

interface SR { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
type SRCtor = new () => SR;
const getSR = (): SRCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

type State = { k: "idle" } | { k: "listening"; interim: string } | { k: "parsing"; text: string } | { k: "done"; text: string; res: VoiceResult } | { k: "err"; text: string; msg: string };

function ticketMarket(t: Record<string, unknown>): string | null {
  const raw = (t.market ?? t.marketId ?? t.symbol) as string | undefined;
  if (!raw) return null;
  const m = marketById(String(raw)) ?? markets.find((x) => x.aliases.includes(String(raw).toLowerCase()) || x.base.toLowerCase() === String(raw).toLowerCase());
  return m?.id ?? null;
}

export function VoiceBar({ variant = "bar" }: { variant?: "bar" | "fab" }) {
  const [supported, setSupported] = useState(false);
  const [text, setText] = useState("");
  const [st, setSt] = useState<State>({ k: "idle" });
  const rec = useRef<SR | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setSupported(!!getSR()); }, []);

  const parse = useCallback(async (transcript: string) => {
    const tx = transcript.trim();
    if (!tx) return;
    setSt({ k: "parsing", text: tx });
    try {
      const res = await post<VoiceResult>("/v1/voice/parse", { transcript: tx });
      setSt({ k: "done", text: tx, res });
      audio.play(res.ok ? "chime" : "crackle");
    } catch (e) {
      setSt({ k: "err", text: tx, msg: isOffline(e) ? "Voice parser offline. The API is unreachable." : (e as Error).message });
    }
  }, []);

  const listen = useCallback(() => {
    const C = getSR();
    if (!C) return;
    if (rec.current) { rec.current.stop(); return; }
    const r = new C();
    r.lang = "en-US"; r.interimResults = true; r.continuous = false;
    let finalText = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript; else interim += res[0].transcript;
      }
      setSt({ k: "listening", interim: finalText + interim });
      setText(finalText + interim);
    };
    r.onerror = (e) => { setSt({ k: "err", text: "", msg: e.error === "not-allowed" ? "Microphone permission was denied." : "Didn't catch that." }); };
    r.onend = () => { rec.current = null; if (finalText) void parse(finalText); else setSt((s) => (s.k === "listening" ? { k: "idle" } : s)); };
    rec.current = r;
    setSt({ k: "listening", interim: "" });
    audio.play("crackle");
    r.start();
  }, [parse]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && variant === "bar") { e.preventDefault(); input.current?.focus(); }
      if (e.key === "Escape") setSt({ k: "idle" });
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [variant]);

  const open = st.k !== "idle";
  const pop = open && (
    <div className="vpop" role="dialog" aria-label="Voice order ticket">
      <div className="vpop-h">
        <span className="kicker">Squawk Mic</span>
        <button className="mini" onClick={() => setSt({ k: "idle" })} aria-label="Close"><Icon name="close" size={14} /></button>
      </div>
      {st.k === "listening" && <div className="vpop-live"><span className="tally-dot" />Listening… <em>{st.interim || "say “long BTC 5x 100 dollars”"}</em></div>}
      {st.k === "parsing" && <div className="vpop-live">Parsing <em>“{st.text}”</em></div>}
      {st.k === "err" && <div className="note bad">{st.msg}{st.text && <><br /><span className="mono">“{st.text}”</span></>}</div>}
      {st.k === "done" && (st.res.ok ? (
        <>
          <p className="vpop-tx mono">“{st.text}”</p>
          <dl className="vticket">
            {Object.entries(st.res.ticket).filter(([, v]) => v !== null && v !== undefined && typeof v !== "object").map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd className="mono">{String(v)}</dd></div>
            ))}
          </dl>
          {(() => { const m = ticketMarket(st.res.ticket); return m ? <Link className="cta cta-sm" href={`/trade/${m}`} onClick={() => setSt({ k: "idle" })}>Review on the {m} ticket</Link> : null; })()}
          <p className="fine-l">Every field is for review. Nothing signs without your wallet.</p>
        </>
      ) : (
        <div className="note">{st.res.reason === "clarify" ? "Close, but ambiguous. Say the market, side and size." : "Didn't catch that."}<br /><span className="mono">“{st.res.transcript}”</span></div>
      ))}
    </div>
  );

  if (variant === "fab") {
    if (!supported) return null;
    return (
      <div className="fab-wrap">
        {pop}
        <button className={`fab ${st.k === "listening" ? "rec" : ""}`} onClick={listen} aria-label={st.k === "listening" ? "Stop listening" : "Squawk an order"}><Icon name="mic" size={22} /></button>
      </div>
    );
  }
  return (
    <div className="vbar-wrap">
      <form className={`search vbar ${st.k === "listening" ? "rec" : ""}`} onSubmit={(e) => { e.preventDefault(); void parse(text); }}>
        {supported ? (
          <button type="button" className="vbar-mic" onClick={listen} aria-label={st.k === "listening" ? "Stop listening" : "Speak an order"}><Icon name="mic" size={18} /></button>
        ) : <Icon name="spark" size={18} />}
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="long btc 5x 100 dollars" aria-label="Type or say an order" autoComplete="off" spellCheck={false} />
        <kbd>/</kbd>
      </form>
      {pop}
    </div>
  );
}
