"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { runtime } from "@/lib/runtime";
import { Lbl, Spec, SpecSheet, Tally } from "./hw";
import { NotAdvice, Offline, PageHead, Section, Skel, StageNote } from "./ui";

/* ---------------------------------------------------------------- instruments */

/** Analogue gauge. With no value the needle rests at the stop and the readout shows a dash: nothing is invented. */
export function Gauge({ label, unit, value, max = 1, readout, note }: { label: string; unit: string; value: number | null; max?: number; readout: string; note: string }) {
  const a0 = -120, a1 = 120;
  const frac = value === null ? 0 : Math.max(0, Math.min(1, value / max));
  const ang = a0 + (a1 - a0) * frac;
  const pt = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return [100 + r * Math.cos(t), 100 + r * Math.sin(t)]; };
  const arc = (r: number) => { const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r); return `M${x0} ${y0} A${r} ${r} 0 1 1 ${x1} ${y1}`; };
  const [nx, ny] = pt(ang, 70);
  return (
    <figure className="gauge" aria-label={`${label}: ${value === null ? "no reading" : readout}`}>
      <svg viewBox="0 0 200 150" aria-hidden="true">
        <path d={arc(82)} className="g-arc" />
        {Array.from({ length: 25 }, (_, i) => { const d = a0 + (i * (a1 - a0)) / 24; const [x0, y0] = pt(d, 82); const [x1, y1] = pt(d, i % 6 === 0 ? 70 : 76); return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={i % 6 === 0 ? "g-tk maj" : "g-tk"} />; })}
        <line x1={100} y1={100} x2={nx} y2={ny} className={`g-needle ${value === null ? "rest" : ""}`} />
        <circle cx={100} cy={100} r={5} className="g-hub" />
      </svg>
      <figcaption>
        <Lbl>{label}</Lbl>
        <b className="mono">{readout}</b>
        <span className="mono g-unit">{unit} · {note}</span>
      </figcaption>
    </figure>
  );
}

/** A vertical fader parked at zero, with a cap marker. */
export function FaderGauge({ label, capPct, capLabel, value }: { label: string; capPct: number; capLabel: string; value: number | null }) {
  const v = value ?? 0;
  return (
    <figure className="vfad" aria-label={`${label}: ${value === null ? "no reading" : `${v}%`}, cap ${capPct}%`}>
      <div className="vfad-track" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => <i key={i} style={{ bottom: `${i * 10}%` }} className="vfad-tick"><span className="mono">{i % 2 === 0 ? 100 - (10 - i) * 10 : ""}</span></i>)}
        <span className="vfad-cap" style={{ bottom: `${capPct}%` }}><span className="mono">{capLabel}</span></span>
        <span className="vfad-cap-zone" style={{ bottom: `${capPct}%` }} />
        <span className="vfad-knob" style={{ bottom: `${v}%` }} />
      </div>
      <figcaption><Lbl>{label}</Lbl><b className="mono">{value === null ? "—" : `${v}%`}</b></figcaption>
    </figure>
  );
}

/** Seven-segment style readout plate with no reading. */
export function Plate({ k, v, sub }: { k: string; v: ReactNode; sub?: string }) {
  return (
    <div className="plate">
      <Lbl>{k}</Lbl>
      <b className={`seg7 ${v === null ? "" : "on"}`}>{v === null ? <><span className="seg7-off" data-ghost="888,888" aria-hidden="true" /><span className="sr-only">no reading</span></> : v}</b>
      {sub && <span className="mono">{sub}</span>}
    </div>
  );
}

export function EmptyTable({ caption, cols, code, children }: { caption: string; cols: string[]; code: string; children: ReactNode }) {
  return (
    <div className="tbl-wrap" tabIndex={0}>
      <table className="tbl etbl">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{cols.map((c, i) => <th key={c} scope="col" className={i > 0 ? "r" : ""}>{c}</th>)}</tr></thead>
        <tbody><tr><td colSpan={cols.length} className="etbl-none"><span className="mono">{code}</span>{children}</td></tr></tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------- live */

type StreamsProbe = { state: "off" } | { state: "down" } | { state: "unconfigured"; message: string } | { state: "up"; streams: unknown[] };

function useStreamsProbe() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => setUrl(runtime().streamsUrl), []);
  const q = useQuery({
    queryKey: ["streams-probe", url],
    enabled: url !== null,
    retry: 0,
    refetchInterval: 60_000,
    queryFn: async (): Promise<StreamsProbe> => {
      if (!url) return { state: "off" };
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      try {
        const r = await fetch(`${url}/v1/streams`, { signal: ctrl.signal });
        let j: { message?: string; error?: string; streams?: unknown[] } = {};
        try { j = await r.json(); } catch { /* not json */ }
        if (r.status === 503) return { state: "unconfigured", message: j.message ?? j.error ?? "Streams not configured" };
        if (!r.ok) return { state: "down" };
        return { state: "up", streams: Array.isArray(j.streams) ? j.streams : [] };
      } catch {
        return { state: "down" };
      } finally {
        clearTimeout(t);
      }
    },
  });
  return { url, ...q };
}

function Bars() {
  return (
    <span className="bars" aria-hidden="true">
      <span className="bars-top">{["#bdbdc2", "#a4a4aa", "#8a8a91", "#ff37c7", "#6e6e75", "#55555b", "#3c3c41"].map((c) => <i key={c} style={{ background: c }} />)}</span>
      <span className="bars-mid">{["#2a2a2e", "#000", "#3c3c41", "#000", "#55555b", "#000", "#6e6e75"].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
      <span className="bars-low"><i /><i /><i /><i /></span>
    </span>
  );
}

export function LiveView() {
  const probe = useStreamsProbe();
  const p = probe.data;
  const up = p?.state === "up";
  const n = up ? (p as { streams: unknown[] }).streams.length : 0;
  const svc = probe.url === null || probe.isLoading ? "PROBING" : !probe.url || p?.state === "off" ? "NOT DEPLOYED" : p?.state === "down" ? "UNREACHABLE" : p?.state === "unconfigured" ? "NO CREDENTIALS" : up ? "ONLINE" : "—";
  return (
    <>
      <PageHead ch="05" kicker="On air" title="Live" sub="Traders stream their desk. Every call they post rides on the video as a lower-third you can copy or fade, driven by Squawk's ledger, so editing the video can't fake one."
        right={<><NotAdvice>NOT ADVICE · SQUAWK PAYS STREAMERS WHEN YOU COPY</NotAdvice><span className="eqtag">18+</span></>}
        meta={<StageNote stage={2} live={false}>Live streams stay off until legal sign-off.</StageNote>} />
      <section className="wall" aria-label="Multiview">
        <div className="tile pgm-tile">
          <div className="tile-bar mono"><span><Tally on={false} size="sm" label="PGM" /></span><span>{up ? `${n} ${n === 1 ? "room" : "rooms"}` : "no feed"}</span></div>
          <div className="tile-screen">
            <Bars />
            <div className="tile-msg">
              <span className="mono nosig-big">NO SIGNAL</span>
              <b>Nobody&apos;s on air yet.</b>
              <p>When a stream starts it shows here with its Gang, its open calls, and a standing disclosure: streamers are paid when you copy.</p>
            </div>
          </div>
          <div className="tile-third mono" aria-hidden="true"><span>LOWER THIRD</span><span>calls ride here, from the ledger</span></div>
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="tile" aria-hidden="true">
            <div className="tile-bar mono"><span>IN {String(i + 1).padStart(2, "0")}</span><span>—</span></div>
            <div className="tile-screen"><Bars /><span className="mono tile-ns">NO SIGNAL</span></div>
          </div>
        ))}
      </section>
      <div className="pg-g g-84">
        <Section n="A" title="Stream service" aside={<span className={`eqtag ${up ? "" : "eqtag-warn"}`}>{svc}</span>}>
          <div style={{ paddingTop: 14 }}>
            {probe.url === null || probe.isLoading ? <Skel w={280} h={44} />
              : !probe.url || p?.state === "off" ? <Offline what="Stream service not deployed">No stream service is configured for this site, so nobody can go live.</Offline>
              : p?.state === "down" ? <Offline what="Stream service unreachable">The stream service did not answer. Nothing is shown rather than a fake room. <button className="linkbtn" onClick={() => void probe.refetch()}>Retry</button></Offline>
              : p?.state === "unconfigured" ? <Offline what="Streams not configured">The stream service is running but has no video credentials yet ({p.message}). Going live stays off until it does.</Offline>
              : up ? <p className="note info" role="status">Stream service online · {n} live {n === 1 ? "room" : "rooms"}.</p>
              : null}
          </div>
        </Section>
        <Section n="B" title="On the wall">
          <SpecSheet>
            <Spec k="Inputs" v="one per live room" />
            <Spec k="Lower third" v="calls from the ledger" />
            <Spec k="Disclosure" v="always on screen" />
            <Spec k="Age gate" v="18+" />
          </SpecSheet>
        </Section>
      </div>
    </>
  );
}

