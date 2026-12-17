"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { post, isOffline, type VoiceResult, type VoiceTicket } from "@/lib/api";
import { audio } from "@/lib/audio";
import { marketById, params } from "@squawk/config";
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

const ACTION_LABEL: Record<VoiceTicket["action"], string> = {
  long: "Open long", short: "Open short", buy: "Spot buy", sell: "Spot sell", close: "Close position",
  reduce: "Reduce position", copy: "Copy a call", fade: "Fade a call", cancel: "Cancel",
};

const isTyping = (el: EventTarget | null) => {
  const h = el as HTMLElement | null;
  if (!h || !h.tagName) return false;
  const tag = h.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A" || h.isContentEditable;
};

/** A reviewable ticket: every field the grammar heard, what it maps to, and where to review it. */
function VoiceTicketView({ t, transcript, onDone }: { t: VoiceTicket; transcript: string; onDone: () => void }) {
  const m = t.marketId ? marketById(t.marketId) : undefined;
  const perp = t.action === "long" || t.action === "short";
  const lev = m ? params.leverage[m.kind] : null;
  const warns: string[] = [];
  if (perp && !m) warns.push("No market heard. Say one, e.g. \u201cBTC\u201d.");
  if (perp && m?.launch === "gated") warns.push(`${m.id} is gated: no verified price feed yet.`);
  if (perp && lev && t.leverage && t.leverage > lev.base) warns.push(`${t.leverage}\u00d7 is above the ${lev.base}\u00d7 cap for ${m!.kind.toLowerCase()} markets; the ticket clamps it to ${lev.base}\u00d7.`);
  if (perp && !t.sizeUsd) warns.push("No amount heard. Set margin on the ticket.");
  const sizeLabel = perp ? "Margin" : t.action === "buy" || t.action === "sell" ? "Spend" : t.action === "copy" || t.action === "fade" ? "Copy size" : "Amount";
  const rows: [string, string][] = [["Action", ACTION_LABEL[t.action]]];
  if (t.marketId) rows.push(["Market", t.marketId]);
  if (t.side && !perp) rows.push(["Side", t.side]);
  if (perp) rows.push(["Leverage", t.leverage ? `${t.leverage}\u00d7` : "not said (1\u00d7)"]);
  if (t.sizeUsd) rows.push([sizeLabel, `$${t.sizeUsd.toLocaleString("en-US")} USDG`]);
  if (t.handle) rows.push(["Caller", `@${t.handle}`]);

  let next: React.ReactNode = null;
  if (perp && m && m.launch !== "gated") {
    const qs = new URLSearchParams({ side: t.action, from: "voice" });
    if (t.leverage) qs.set("lev", String(t.leverage));
    if (t.sizeUsd) qs.set("margin", String(t.sizeUsd));
    next = <Link className="key key-pink key-sm" href={`/trade/${m.id}?${qs}`} onClick={onDone}>Review on the {m.id} ticket</Link>;
  } else if (t.action === "buy" || t.action === "sell") {
    next = <Link className="key key-pink key-sm" href="/spot" onClick={onDone}>Review on the spot ticket</Link>;
  } else if (t.action === "copy" || t.action === "fade") {
    next = <p className="muted-sm" style={{ margin: 0 }}>Copy and fade happen on a live call card inside its 3:00 window. No calls exist until the contracts are deployed.</p>;
  } else if (t.action === "close" || t.action === "reduce") {
    next = <p className="muted-sm" style={{ margin: 0 }}>You have no open positions: perps settle on contracts that aren&apos;t deployed yet.</p>;
  } else if (t.action === "cancel") {
    next = <button className="key key-ghost key-sm" onClick={onDone}>Dismiss</button>;
  }
  return (
    <>
      <p className="vpop-tx mono">“{transcript}”</p>
      <dl className="vticket" aria-label="Parsed order">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}
      </dl>
      {warns.map((w) => <div key={w} className="note warn" style={{ margin: "0 0 10px" }}>{w}</div>)}
      {next}
      <p className="fine-l">Every field is for review. Nothing signs without your wallet.</p>
    </>
  );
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
    r.onerror = (e) => { setSt({ k: "err", text: finalText, msg: e.error === "not-allowed" ? "Microphone permission was denied." : e.error === "no-speech" ? "Didn't catch that. No speech heard." : "Didn't catch that." }); };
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
      if (e.key === "Escape") { rec.current?.abort(); setSt({ k: "idle" }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [variant]);

  // Desktop push-to-talk: hold Space anywhere except while typing or on a control.
  const ptt = useRef(false);
  useEffect(() => {
    if (variant !== "bar" || !supported) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      if (!rec.current) { ptt.current = true; listen(); }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !ptt.current) return;
      e.preventDefault();
      ptt.current = false;
      rec.current?.stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [variant, supported, listen]);

  const open = st.k !== "idle";
  const pop = open && (
    <div className="vpop" role="dialog" aria-label="Voice order ticket">
      <div className="vpop-h">
        <span className="lbl">Squawk Mic</span>
        <button className="tkey" onClick={() => setSt({ k: "idle" })} aria-label="Close"><Icon name="close" size={14} /></button>
      </div>
      {st.k === "listening" && <div className="vpop-live" aria-live="polite"><span className="rec-dot" />Listening… <em>{st.interim || "say “long BTC 5x 100 dollars”"}</em></div>}
      {st.k === "parsing" && <div className="vpop-live">Parsing <em>“{st.text}”</em></div>}
      {st.k === "err" && <div className="note bad">{st.msg}{st.text && <><br /><span className="mono">“{st.text}”</span></>}</div>}
      {st.k === "done" && (st.res.ok ? (
        <VoiceTicketView t={st.res.ticket} transcript={st.text} onDone={() => setSt({ k: "idle" })} />
      ) : (
        <div className="note" role="alert">
          <b>Didn&apos;t catch that.</b> {st.res.reason === "clarify" ? (st.res.detail ?? "Close, but ambiguous.") + " Say the market, side and size." : "Try \u201clong BTC 5x 100 dollars\u201d."}
          <br /><span className="mono">Heard: “{st.res.transcript || st.text}”</span>
        </div>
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
        <kbd title={supported ? "Press / to type, hold Space to talk" : "Press / to type"}>{supported ? "/ \u00b7 space" : "/"}</kbd>
      </form>
      {pop}
    </div>
  );
}
