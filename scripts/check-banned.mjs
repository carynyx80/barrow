// CI guard (spec §0.3/§0.6): banned marketing words and placeholder markers in shipped source.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const banned = ["guaranteed", "risk-free", "sure thing", "can't lose", "100% win", "signals service", "financial advice", "passive income", "unhackable", "insured", "lorem", "TODO", "FIXME"];
const roots = ["apps/web/src", "apps/web/app", "apps/api/src", "packages/config/src"];
const allowContext = [/not (?:financial )?advice/i, /no .*financial advice/i];
let hits = 0;
const walk = (d) => { try { for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p);
  if (s.isDirectory()) { if (!["node_modules", ".next"].includes(f)) walk(p); }
  else if (/\.(tsx?|jsx?|css|md|mdx)$/.test(f)) {
    readFileSync(p, "utf8").split("\n").forEach((line, i) => {
      for (const w of banned) if (line.toLowerCase().includes(w.toLowerCase()) && !(w === "financial advice" && allowContext.some((r) => r.test(line)))) {
        hits++; console.log(`${p}:${i + 1}: banned "${w}"`); }
    }); } } } catch {} };
roots.forEach(walk);
if (hits) { console.error(`${hits} banned-word hit(s)`); process.exit(1); } else console.log("banned-words: clean");
