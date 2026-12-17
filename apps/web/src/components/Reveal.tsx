"use client";
import { useEffect, useRef } from "react";

// Tagline reveal: each word lifts from muted to full as it crosses the trigger line.
export function Reveal({ text, pink = [] }: { text: string; pink?: string[] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const words = Array.from(el.querySelectorAll<HTMLSpanElement>(".w"));
    if (document.documentElement.dataset.motion === "reduced") { words.forEach((w) => w.classList.add("on")); return; }
    const io = new IntersectionObserver((ents) => {
      ents.forEach((e) => { if (e.isIntersecting) { const i = Number((e.target as HTMLElement).dataset.i); setTimeout(() => e.target.classList.add("on"), (i % 6) * 40); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -30% 0px" });
    words.forEach((w) => io.observe(w));
    return () => io.disconnect();
  }, []);
  const lines = text.split("\n");
  let i = 0;
  return (
    <section className="reveal-sec" aria-label={text.replace(/\n/g, " ")}>
      <p ref={ref} aria-hidden="true">
        {lines.map((ln, li) => (
          <span key={li}>
            {ln.split(" ").map((w, wi) => {
              const idx = i++;
              return <span key={wi}><span className={`w ${pink.includes(w.replace(/[.,]/g, "")) ? "pink" : ""}`} data-i={idx}>{w}</span>{" "}</span>;
            })}
            {li < lines.length - 1 && <br />}
          </span>
        ))}
      </p>
    </section>
  );
}
