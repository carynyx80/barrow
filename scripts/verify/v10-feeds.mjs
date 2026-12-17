// V10 — per-feed heartbeat / update cadence by walking round history (getRoundData) backwards from the latest
// round of the current phase. Also V11 (sequencer uptime feed) and V13 (gold feed) notes.
// Heartbeat estimate = the largest gap between consecutive updates in the sampled window (a deviation-driven
// feed updates more often; the max gap approaches the configured heartbeat when price is calm).
// Stock/ETF feeds are market-hours driven: their max gap reflects the weekend/overnight closure, so the
// weekday-only max gap is reported separately.
// Usage: node scripts/verify/v10-feeds.mjs  [WINDOW_H=168] [MAX_ROUNDS=600]
import { read, tryRead, pinBlock, saveCheck, j, FEEDS } from "./lib.mjs";
import { AGG } from "./lib.mjs";

const WINDOW_H = Number(process.env.WINDOW_H ?? 168);
const MAX_ROUNDS = Number(process.env.MAX_ROUNDS ?? 600);
const head = await pinBlock();
const now = head.timestamp;
const result = {};

for (const [name, feed] of Object.entries(FEEDS)) {
  const desc = await tryRead(feed, AGG, "description", [], head.number);
  const latest = await read(feed, AGG, "latestRoundData", [], head.number);
  const rid = latest[0];
  const phase = rid >> 64n;
  let agg = rid & ((1n << 64n) - 1n);
  const ts = [Number(latest[3])];
  const answers = [Number(latest[1]) / 1e8];
  let errors = 0;
  while (agg > 1n && ts.length < MAX_ROUNDS && now - ts[ts.length - 1] < WINDOW_H * 3600) {
    const batch = [];
    for (let k = 1n; k <= 10n && agg - k >= 1n; k++) batch.push((phase << 64n) | (agg - k));
    const got = await Promise.all(batch.map((r) => tryRead(feed, AGG, "getRoundData", [r], head.number)));
    for (const g of got) {
      if (!g.ok) { errors++; continue; }
      ts.push(Number(g.value[3]));
      answers.push(Number(g.value[1]) / 1e8);
    }
    agg -= BigInt(batch.length);
    if (errors > 20) break;
  }
  const gaps = [];
  const weekdayGaps = [];
  for (let i = 0; i < ts.length - 1; i++) {
    const g = ts[i] - ts[i + 1];
    gaps.push(g);
    const d0 = new Date(ts[i + 1] * 1000).getUTCDay();
    const d1 = new Date(ts[i] * 1000).getUTCDay();
    if (g < 20 * 3600 && d0 >= 1 && d0 <= 5 && d1 >= 1 && d1 <= 5) weekdayGaps.push(g);
  }
  const sorted = [...gaps].sort((a, b) => a - b);
  const pct = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null);
  result[name] = {
    feed, description: desc.ok ? desc.value : null, phaseId: Number(phase), latestRound: rid.toString(),
    latestAnswer: Number(latest[1]) / 1e8, ageSecAtPin: now - Number(latest[3]),
    roundsSampled: ts.length, windowCoveredH: +((now - ts[ts.length - 1]) / 3600).toFixed(1),
    gapSec: { median: pct(0.5), p95: pct(0.95), max: sorted.length ? sorted[sorted.length - 1] : null },
    weekdayMaxGapSec: weekdayGaps.length ? Math.max(...weekdayGaps) : null,
    heartbeatEstimateSec: sorted.length ? sorted[sorted.length - 1] : null,
    range: answers.length ? { min: Math.min(...answers), max: Math.max(...answers) } : null,
    readErrors: errors,
  };
  console.error(name, result[name].roundsSampled, result[name].windowCoveredH + "h", "max gap", result[name].gapSec.max);
}
const out = {
  id: "V10", block: head.number, blockTimestamp: now, windowTargetH: WINDOW_H, feeds: result,
  note: "Heartbeat = max observed gap; not an official Chainlink parameter. Feeds whose window < 72 h hit MAX_ROUNDS (frequent deviation updates) — their heartbeat is ≥ the reported max gap only if a calm period occurred in-window.",
  V11: "not verified / none found: no sequencer-uptime feed for 4663 known; directory JSON could not be read (see V14). SequencerHeartbeat stays the guard.",
  V13: "none found: no GLD/XAU feed address known for 4663; directory JSON could not be read (see V14). GLD-USD stays gated.",
};
console.log(j(out));
saveCheck("V10", out);
