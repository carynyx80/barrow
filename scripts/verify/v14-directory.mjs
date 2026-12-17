// V14 — re-read the Chainlink feed directory for Robinhood Chain and diff against the §2.3 table.
// Any rotated proxy blocks deploy. If the directory cannot be fetched, the check is recorded as NOT verified
// (deploy stays blocked on V14 until it has been run from a network that can reach the directory).
// Usage: node scripts/verify/v14-directory.mjs
import { saveCheck, j, FEEDS } from "./lib.mjs";

const URL_ = process.env.CHAINLINK_DIRECTORY_URL ?? "https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json";
const out = { id: "V14", url: URL_ };
try {
  const r = await fetch(URL_, { signal: AbortSignal.timeout(20_000) });
  const text = await r.text();
  out.httpStatus = r.status;
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 120)}`);
  const list = JSON.parse(text);
  const byProxy = new Map(list.map((f) => [String(f.proxyAddress ?? f.contractAddress ?? "").toLowerCase(), f]));
  out.directoryEntries = list.length;
  out.diff = Object.entries(FEEDS).map(([name, a]) => {
    const f = byProxy.get(a.toLowerCase());
    return { name, proxy: a, inDirectory: !!f, directoryName: f?.name ?? null, heartbeat: f?.heartbeat ?? null, deviation: f?.threshold ?? null };
  });
  out.sequencerFeeds = list.filter((f) => /sequencer|uptime/i.test(f.name ?? "")).map((f) => f.name);
  out.goldFeeds = list.filter((f) => /gold|xau|gld/i.test(f.name ?? "")).map((f) => ({ name: f.name, proxy: f.proxyAddress }));
  out.status = out.diff.every((d) => d.inDirectory) ? "verified" : "MISMATCH — deploy blocked";
} catch (e) {
  out.status = "not verified";
  out.reason = `directory fetch failed from the build sandbox: ${String(e.cause?.message ?? e.message).slice(0, 200)}`;
}
console.log(j(out));
saveCheck("V14", out);
