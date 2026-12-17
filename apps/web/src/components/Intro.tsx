"use client";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { brand } from "@squawk/config";
import { audio } from "@/lib/audio";
import { usePrefs } from "@/lib/prefs";
import { Mark } from "./Mark";
import { Ticker } from "./Ticker";

const KEY = "sq_intro";
const EASE = [0.32, 0.72, 0, 1] as const;

function wavePath(w = 1000, h = 160) {
  const pts: string[] = [];
  for (let i = 0; i <= 240; i++) {
    const x = (i / 240) * w;
    const u = i / 240;
    const env = Math.pow(Math.sin(Math.PI * u), 1.4) * (0.55 + 0.45 * Math.sin(u * 9.3));
    const y = h / 2 + env * (h * 0.42) * (0.6 * Math.sin(u * 61) + 0.3 * Math.sin(u * 137 + 1.2) + 0.1 * Math.sin(u * 311));
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

export function Intro() {
  const { reduced } = usePrefs();
  const [show, setShow] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const d = useMemo(() => wavePath(), []);
  useEffect(() => {
    if (sessionStorage.getItem(KEY) === "1") setShow(false);
    else document.documentElement.classList.add("intro-on");
  }, []);
  useEffect(() => {
    if (!show) document.documentElement.classList.remove("intro-on");
  }, [show]);

  const finish = (withSound: boolean) => {
    sessionStorage.setItem(KEY, "1");
    audio.unlock();
    if (withSound) { audio.play("chime"); setTimeout(() => audio.play("live"), 260); }
    setLeaving(true);
    setTimeout(() => { setShow(false); document.documentElement.classList.add("intro-seen"); }, reduced ? 10 : 760);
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

  return (
    <div className={`intro ${leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label={`${brand.name} intro`}>
      <button className="intro-skip mono" onClick={() => finish(false)}>Skip</button>
      <div className="intro-stage">
        <div className="intro-light">
          <motion.span className="squawk-light" initial={{ opacity: reduced ? 1 : 0 }}
            animate={reduced ? { opacity: 1 } : { opacity: [0, 1, 0.1, 1, 0.15, 1] }}
            transition={{ duration: dur(0.95), times: [0, 0.15, 0.35, 0.5, 0.7, 1], ease: "linear" }} />
        </div>
        <div className="intro-wave">
          <svg viewBox="0 0 1000 160" preserveAspectRatio="none" aria-hidden="true">
            <path d={d} pathLength={1} className={reduced ? "wave wave-static" : "wave"} fill="none" stroke="var(--pink)" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        <motion.div className="intro-mark" initial={{ opacity: reduced ? 1 : 0, scale: reduced ? 1 : 0.4 }} animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: dur(0.6), delay: t(2.35), ease: EASE }}>
          <Mark size={84} />
        </motion.div>
        <motion.h1 className="intro-word" initial={{ opacity: reduced ? 1 : 0, scale: reduced ? 1 : 1.06, letterSpacing: reduced ? "0.2em" : "0.32em" }}
          animate={{ opacity: 1, scale: 1, letterSpacing: "0.2em" }} transition={{ duration: dur(0.7), delay: t(2.6), ease: EASE }}>
          SQUAWK
        </motion.h1>
        <motion.p className="intro-tag" initial={{ opacity: reduced ? 1 : 0, y: reduced ? 0 : 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: dur(0.6), delay: t(3.0), ease: EASE }}>
          {brand.tagline}
        </motion.p>
        <motion.div className="intro-tape" initial={{ opacity: reduced ? 1 : 0, x: reduced ? 0 : 80 }} animate={{ opacity: 1, x: 0 }}
          transition={{ duration: dur(0.8), delay: t(3.2), ease: EASE }}>
          <Ticker variant="intro" />
        </motion.div>
        <motion.div className="intro-foot" initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: 1 }} transition={{ duration: dur(0.4), delay: t(3.8) }}>
          <motion.span className="onair big on" initial={{ filter: reduced ? "none" : "brightness(.2)" }} animate={{ filter: "none" }} transition={{ delay: t(3.8), duration: dur(0.25) }}>
            <i />ON AIR
          </motion.span>
          <button className="cta intro-enter" onClick={() => finish(true)} autoFocus>Enter the floor</button>
          <span className="intro-fine">Sound starts when you enter. Mute it any time from the top bar.</span>
        </motion.div>
      </div>
      {leaving && !reduced && <div className="enter go intro-flash" aria-hidden="true"><span className="mono">ON AIR</span></div>}
    </div>
  );
}
