"use client";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { brand } from "@squawk/config";
import { audio } from "@/lib/audio";
import { usePrefs } from "@/lib/prefs";
import { Mark } from "./Mark";
import { Ticker } from "./Ticker";
import { Tally } from "./hw";
import { roundsOf, useCandles } from "./Scope";

const KEY = "sq_intro";
const EASE = [0.16, 1, 0.3, 1] as const;

/** Step-hold path of the stored BTC rounds; a flat line when there are none. */
function tracePath(values: number[], w = 1000, h = 140) {
  if (values.length < 2) return `M0 ${h / 2} H${w}`;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const y = (v: number) => (h * 0.86 - ((v - lo) / span) * h * 0.72).toFixed(1);
  let d = `M0 ${y(values[0])}`;
  values.forEach((v, i) => { if (i) d += ` H${((i / (values.length - 1)) * w).toFixed(1)} V${y(v)}`; });
  return d + ` H${w}`;
}

// Power-up: the rules draw, the tally blinks, the scope traces the real rounds, the wordmark stamps.
export function Intro() {
  const { reduced } = usePrefs();
  const [show, setShow] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const q = useCandles("BTC-USD", "5m");
  const d = useMemo(() => tracePath(roundsOf(q.data?.candles).map((r) => r[1])), [q.data]);
  useEffect(() => {
    if (sessionStorage.getItem(KEY) === "1") setShow(false);
    else document.documentElement.classList.add("intro-on");
  }, []);
  useEffect(() => { if (!show) document.documentElement.classList.remove("intro-on"); }, [show]);

  const finish = (withSound: boolean) => {
    sessionStorage.setItem(KEY, "1");
    audio.unlock();
    if (withSound) { audio.play("clack"); setTimeout(() => audio.play("live"), 180); }
    setLeaving(true);
    setTimeout(() => { setShow(false); document.documentElement.classList.add("intro-seen"); }, reduced ? 10 : 520);
  };

  useEffect(() => {
    if (!show) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") finish(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!show) return null;
  const t = (s: number) => (reduced ? 0 : s);
  const dur = (s: number) => (reduced ? 0 : s);
  const letters = brand.name.toUpperCase().split("");

  return (
    <div className={`intro ${leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label={`${brand.name} intro`}>
      <div className="intro-bar">
        <span className="mono">SQUAWK · CONSOLE POWER-UP</span>
        <button className="intro-skip mono" onClick={() => finish(false)}>Skip <kbd>esc</kbd></button>
      </div>
      <motion.span className="intro-rule r1" initial={{ scaleX: reduced ? 1 : 0 }} animate={{ scaleX: 1 }} transition={{ duration: dur(0.7), ease: EASE }} />
      <motion.span className="intro-rule r2" initial={{ scaleX: reduced ? 1 : 0 }} animate={{ scaleX: 1 }} transition={{ duration: dur(0.7), delay: t(0.1), ease: EASE }} />
      <div className="intro-stage">
        <motion.div className="intro-tally" initial={{ opacity: reduced ? 1 : 0 }}
          animate={reduced ? { opacity: 1 } : { opacity: [0, 1, 0.15, 1, 0.2, 1] }}
          transition={{ duration: dur(0.9), delay: t(0.25), times: [0, 0.15, 0.35, 0.5, 0.7, 1], ease: "linear" }}>
          <Tally on size="lg" />
        </motion.div>
        <div className="intro-scope" aria-hidden="true">
          <svg viewBox="0 0 1000 140" preserveAspectRatio="none">
            {!q.isLoading && <path key={d} d={d} pathLength={1} fill="none" stroke="var(--text)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className={reduced ? "intro-trace done" : "intro-trace"} />}
          </svg>
          <span className="intro-scope-k mono">BTC/USD · {q.data?.candles?.length ? `${q.data.candles.length} stored rounds` : q.isLoading ? "reading rounds…" : "no rounds read"}</span>
        </div>
        <h1 className="intro-word" aria-label={brand.name}>
          {letters.map((l, i) => (
            <motion.span key={i} aria-hidden="true" initial={{ opacity: reduced ? 1 : 0, y: reduced ? 0 : "0.06em", scaleY: reduced ? 1 : 1.18 }}
              animate={{ opacity: 1, y: 0, scaleY: 1 }} transition={{ duration: dur(0.18), delay: t(1.7 + i * 0.07), ease: "easeOut" }}>{l}</motion.span>
          ))}
        </h1>
        <motion.div className="intro-under" initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: 1 }} transition={{ duration: dur(0.4), delay: t(2.35) }}>
          <Mark size={28} lit />
          <p className="intro-tag">{brand.tagline}</p>
        </motion.div>
        <motion.div className="intro-tape" initial={{ opacity: reduced ? 1 : 0, x: reduced ? 0 : 60 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: dur(0.7), delay: t(2.5), ease: EASE }}>
          <Ticker variant="intro" />
        </motion.div>
        <motion.div className="intro-foot" initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: 1 }} transition={{ duration: dur(0.3), delay: t(2.8) }}>
          <button className="key key-pink key-lg" onClick={() => finish(true)} autoFocus>Enter the floor</button>
          <span className="intro-fine">Sound starts when you enter. Mute it from the top bar.</span>
        </motion.div>
      </div>
    </div>
  );
}
