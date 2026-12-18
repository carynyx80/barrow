"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { runtime } from "@/lib/runtime";
import { Spec, SpecSheet } from "./hw";
import { NotAdvice, Offline, PageHead, Section, Skel } from "./ui";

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

export function LiveView() {
  const probe = useStreamsProbe();
  const p = probe.data;
  const up = p?.state === "up";
  const n = up ? (p as { streams: unknown[] }).streams.length : 0;
  const svc = probe.url === null || probe.isLoading ? "Checking" : up ? "Open" : p?.state === "down" ? "Unavailable" : "Opening soon";
  return (
    <div className="wrap">
      <PageHead ch="05" kicker="Streams" title="Live" sub="Traders stream their desk. Every call they post rides on the video as a caption you can copy or fade, driven by Barrow's ledger, so editing the video can't fake one."
        right={<><NotAdvice>Not advice · Barrow pays streamers when you copy</NotAdvice><span className="tag">18+</span></>} />
      <section className="balblock live-block" aria-labelledby="live-h">
        <div className="bal-main">
          <h2 id="live-h" className="bal-k">On air now</h2>
          <p className="bal-v"><span className="bignum">{up ? n : 0}</span></p>
          <p className="bal-msg">{up && n > 0 ? `${n} ${n === 1 ? "room is" : "rooms are"} streaming.` : "Nobody's on air yet. When a stream starts it shows here with its Gang, its open calls, and a standing disclosure: streamers are paid when you copy."}</p>
        </div>
      </section>
      <div className="cols cols-7-5">
        <Section n="1" title="Streaming" id="svc-h" aside={<span className={`tag ${up ? "" : "tag-warn"}`}>{svc}</span>}>
          {probe.url === null || probe.isLoading ? <Skel w={280} h={44} />
            : p?.state === "down" ? <Offline what="Streams unavailable">Streams can&apos;t be loaded right now. Nothing is shown rather than a fake room. <button className="linkbtn" onClick={() => void probe.refetch()}>Retry</button></Offline>
            : !up ? <p className="note info" role="status">Streaming opens soon. Calls, copies and fades work today on the <a className="xlink" href="/">Floor</a> and in <a className="xlink" href="/gangs">Gangs</a>.</p>
            : <p className="note info" role="status">Streaming is open · {n} live {n === 1 ? "room" : "rooms"}.</p>}
        </Section>
        <Section n="2" title="How a stream works" id="wall-h">
          <SpecSheet>
            <Spec k="Streams" v="one per live room" />
            <Spec k="Captions" v="calls from the ledger" />
            <Spec k="Disclosure" v="always on screen" />
            <Spec k="Age gate" v="18+" />
          </SpecSheet>
        </Section>
      </div>
    </div>
  );
}
