/**
 * @squawk/voice-grammar — deterministic order grammar for Barrow Mic (spec §9.1).
 *
 * parseUtterance("long btc 5x 100 dollars")
 *   → { ok: true, ticket: { action: "long", marketId: "BTC-USD", side: "long", leverage: 5, sizeUsd: 100 } }
 *
 * Anything ambiguous returns { ok: false, reason: "clarify" }; nothing recognisable returns "no-match".
 * `sizeUsd` is the USD amount the user said (margin for perps, spend for spot, copy size for copy/fade).
 */
import { z } from "zod";
import { markets, params, type MarketEntry } from "@squawk/config";

export const ACTIONS = ["long", "short", "buy", "sell", "close", "reduce", "copy", "fade", "cancel"] as const;
export type Action = (typeof ACTIONS)[number];

export const TicketSchema = z
  .object({
    action: z.enum(ACTIONS),
    marketId: z.string().min(1).optional(),
    side: z.enum(["long", "short", "buy", "sell"]).optional(),
    leverage: z.number().positive().max(100).optional(),
    sizeUsd: z.number().positive().max(1_000_000_000).optional(),
    handle: z.string().regex(/^[a-z0-9_]{1,20}$/).optional(),
  })
  .strict();
export type Ticket = z.infer<typeof TicketSchema>;

export const ParseResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), ticket: TicketSchema }),
  z.object({ ok: z.literal(false), reason: z.enum(["clarify", "no-match"]), detail: z.string().optional() }),
]);
export type ParseResult = z.infer<typeof ParseResultSchema>;

// ───────────────────────── lexicon ─────────────────────────

const VERBS: Record<string, Action> = {
  long: "long", longs: "long", short: "short", shorts: "short",
  buy: "buy", purchase: "buy", sell: "sell",
  close: "close", exit: "close", flatten: "close",
  reduce: "reduce", trim: "reduce",
  copy: "copy", tail: "copy", fade: "fade",
  cancel: "cancel", abort: "cancel", nevermind: "cancel", scratch: "cancel",
};

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const MULT: Record<string, number> = { hundred: 100, thousand: 1000, k: 1000, grand: 1000 };
const MONEY_UNITS = new Set(["dollar", "dollars", "bucks", "buck", "usd", "usdg", "usdc", "usdt", "grand"]);
const LEV_UNITS = new Set(["x", "times", "leverage", "lev"]);
const FILLER = new Set([
  "my", "the", "of", "on", "in", "with", "for", "please", "position", "positions", "a", "an", "go", "going",
  "and", "to", "by", "size", "worth", "market", "now", "order", "me", "i", "want", "wanna", "lets", "let's",
  "it", "this", "that", "call", "trade", "some", "using", "squawk", "barrow", "hey", "ok", "okay", "yo", "just", "get",
  "put", "open", "up", "out", "all", "entire", "whole", "at", "is", "be", "would", "like", "can", "you",
  "mind", "never", "uh", "um", "erm", "hmm", "leverage", "lev", "times", "x", "dollars", "dollar", "bucks", "usd", "usdg",
]);

interface AliasHit { market: MarketEntry }
const ALIASES = new Map<string, AliasHit>();
for (const m of markets) {
  for (const a of [...m.aliases, m.base.toLowerCase(), m.id.toLowerCase()]) ALIASES.set(a, { market: m });
}

// Spot-only base-unit words that signal a size in tokens, not dollars ("0.1 eth").
const BASE_UNITS = new Set<string>([...ALIASES.keys(), "eth", "btc", "shares", "share", "coins", "tokens"]);

// ───────────────────────── tokenizer ─────────────────────────

function normalize(input: string): string[] {
  let s = input.toLowerCase().normalize("NFKC");
  s = s.replace(/[’']/g, "'");
  s = s.replace(/(\d),(?=\d{3}\b)/g, "$1");
  s = s.replace(/s\s*&\s*p(\s*500)?/g, " s&p ").replace(/s and p(\s*500)?/g, " s&p ");
  s = s.replace(/nasdaq[\s-]*100/g, " nasdaq ").replace(/micro\s+strategy/g, " microstrategy ");
  s = s.replace(/never\s+mind/g, " nevermind ");
  s = s.replace(/(\d)\s*%/g, "$1 percent");
  s = s.replace(/\$\s*(\d)/g, "$$$1");
  s = s.replace(/(\d)\s*\$(?!\d)/g, "$1 dollars");
  s = s.replace(/[!?,;:"()[\]{}]/g, " ");
  s = s.replace(/\.(\s|$)/g, " ");
  return s.match(/[@$]?[a-z0-9_.&'-]+|\$/g) ?? [];
}

// ───────────────────────── numbers ─────────────────────────

interface NumberHit { value: number; next: number; ambiguous: boolean }

function isNumberWord(t: string | undefined): boolean {
  return t !== undefined && (t in ONES || t in TENS || t === "hundred" || t === "thousand");
}

function parseDigits(tok: string): number | null {
  const m = /^\$?(\d+(?:\.\d+)?)(k)?$/.exec(tok);
  if (!m) return null;
  const v = Number(m[1]) * (m[2] ? 1000 : 1);
  return Number.isFinite(v) ? v : null;
}

/** Parse a number starting at tokens[i] (digits or words). */
function readNumber(tokens: string[], i: number): NumberHit | null {
  const t = tokens[i];
  const digits = parseDigits(t);
  if (digits !== null) {
    let v = digits;
    let j = i + 1;
    while (tokens[j] && tokens[j] in MULT && tokens[j] !== "grand") {
      v *= MULT[tokens[j]];
      j++;
    }
    return { value: v, next: j, ambiguous: false };
  }
  // "a hundred", "an thousand"
  let j = i;
  if ((t === "a" || t === "an") && tokens[i + 1] === "grand") return { value: 1, next: i + 1, ambiguous: false };
  if ((t === "a" || t === "an") && (tokens[i + 1] === "hundred" || tokens[i + 1] === "thousand")) {
    j = i + 1;
  } else if (!isNumberWord(t)) {
    return null;
  }
  let total = 0;
  let current = 0;
  let consumed = false;
  let ambiguous = false;
  let last: "ones" | "tens" | "mult" | null = null;
  while (j < tokens.length) {
    const w = tokens[j];
    if (w in ONES) {
      if (last === "ones" || (last === "tens" && ONES[w] >= 10)) ambiguous = true;
      current += ONES[w];
      last = "ones";
    } else if (w in TENS) {
      if (last === "ones" || last === "tens") ambiguous = true; // "one fifty", "twenty thirty"
      current += TENS[w];
      last = "tens";
    } else if (w === "hundred") {
      current = (current || 1) * 100;
      last = "mult";
    } else if (w === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
      last = "mult";
    } else if (w === "and" && consumed && isNumberWord(tokens[j + 1])) {
      // "one hundred and fifty"
    } else if (w === "point" && consumed && tokens[j + 1] && (tokens[j + 1] in ONES || /^\d+$/.test(tokens[j + 1]))) {
      let frac = "";
      j++;
      while (j < tokens.length && (tokens[j] in ONES && ONES[tokens[j]] < 10 || /^\d+$/.test(tokens[j]))) {
        frac += tokens[j] in ONES ? String(ONES[tokens[j]]) : tokens[j];
        j++;
      }
      return { value: total + current + Number(`0.${frac}`), next: j, ambiguous };
    } else {
      break;
    }
    consumed = true;
    j++;
  }
  if (!consumed) return null;
  return { value: total + current, next: j, ambiguous };
}

// ───────────────────────── parser ─────────────────────────

interface Collected {
  verbs: Action[];
  markets: MarketEntry[];
  handles: string[];
  leverage: number[];
  money: number[];
  bare: number[];
  unknown: string[];
  flags: Set<"ambiguous-number" | "base-size" | "percent">;
}

function collect(tokens: string[]): Collected {
  const c: Collected = { verbs: [], markets: [], handles: [], leverage: [], money: [], bare: [], unknown: [], flags: new Set() };
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];

    if (t.startsWith("@")) {
      const h = t.slice(1).replace(/[^a-z0-9_]/g, "");
      if (h) c.handles.push(h);
      i++;
      continue;
    }
    // "5x" / "x5" / "5.5x"
    const lev = /^(?:(\d+(?:\.\d+)?)x|x(\d+(?:\.\d+)?))$/.exec(t);
    if (lev) {
      c.leverage.push(Number(lev[1] ?? lev[2]));
      i++;
      continue;
    }
    if ((t === "leverage" || t === "lev") && tokens[i + 1]) {
      let k = i + 1;
      if (tokens[k] === "of") k++;
      const n = tokens[k] !== undefined ? readNumber(tokens, k) : null;
      if (n) {
        c.leverage.push(n.value);
        if (n.ambiguous) c.flags.add("ambiguous-number");
        i = n.next;
        if (tokens[i] === "x" || tokens[i] === "times") i++;
        continue;
      }
    }
    if (t === "$") {
      const n = tokens[i + 1] !== undefined ? readNumber(tokens, i + 1) : null;
      if (n) {
        c.money.push(n.value);
        i = n.next;
        continue;
      }
      i++;
      continue;
    }
    const n = readNumber(tokens, i);
    if (n) {
      if (n.ambiguous) c.flags.add("ambiguous-number");
      const isDollarPrefixed = t.startsWith("$");
      const unit = tokens[n.next];
      if (isDollarPrefixed) {
        c.money.push(n.value);
        i = n.next;
        if (unit && MONEY_UNITS.has(unit)) i++;
      } else if (unit === "grand") {
        c.money.push(n.value * 1000);
        i = n.next + 1;
      } else if (unit && MONEY_UNITS.has(unit)) {
        c.money.push(n.value);
        i = n.next + 1;
      } else if (unit && LEV_UNITS.has(unit)) {
        c.leverage.push(n.value);
        i = n.next + 1;
        if (unit === "times" && (tokens[i] === "leverage" || tokens[i] === "lev")) i++;
      } else if (unit === "percent" || unit === "pct") {
        c.flags.add("percent");
        i = n.next + 1;
      } else if (unit && BASE_UNITS.has(unit)) {
        // "0.1 eth" — a token amount, not dollars. Record the market too.
        c.flags.add("base-size");
        const hit = ALIASES.get(unit);
        if (hit) c.markets.push(hit.market);
        i = n.next + 1;
      } else {
        c.bare.push(n.value);
        i = n.next;
      }
      continue;
    }
    if (t in VERBS) {
      c.verbs.push(VERBS[t]);
      i++;
      continue;
    }
    const alias = ALIASES.get(t);
    if (alias) {
      c.markets.push(alias.market);
      i++;
      continue;
    }
    if (t === "at") {
      const nx = tokens[i + 1];
      if (nx && !FILLER.has(nx) && !ALIASES.has(nx) && !(nx in VERBS) && !readNumber(tokens, i + 1) && !/^\d/.test(nx) && !/^x\d/.test(nx)) {
        const h = nx.replace(/[^a-z0-9_]/g, "");
        if (h) c.handles.push(h);
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (FILLER.has(t)) {
      i++;
      continue;
    }
    c.unknown.push(t);
    i++;
  }
  return c;
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
const clarify = (detail: string): ParseResult => ({ ok: false, reason: "clarify", detail });

function maxLeverage(m: MarketEntry): number {
  return params.leverage[m.kind].hard;
}

export function parseUtterance(transcript: string): ParseResult {
  if (typeof transcript !== "string" || transcript.trim().length === 0) {
    return { ok: false, reason: "no-match", detail: "empty transcript" };
  }
  if (transcript.length > 300) return clarify("transcript too long");
  const tokens = normalize(transcript);
  const c = collect(tokens);

  let verbs = uniq(c.verbs);
  const mkts = uniq(c.markets);
  const handles = uniq(c.handles);
  const levs = uniq(c.leverage);
  const money = c.money;
  const bare = c.bare;

  const somethingHeard = mkts.length + handles.length + levs.length + money.length + bare.length > 0;
  if (verbs.length === 0) {
    return somethingHeard ? clarify("no action word (long, short, buy, sell, close, reduce, copy, fade, cancel)") : { ok: false, reason: "no-match" };
  }
  if (verbs.includes("cancel")) {
    return verbs.length === 1 ? { ok: true, ticket: { action: "cancel" } } : clarify("cancel mixed with another action");
  }

  // "close my btc long" / "reduce short eth" → close/reduce with explicit side
  let explicitSide: "long" | "short" | undefined;
  if (verbs.length === 2 && (verbs.includes("close") || verbs.includes("reduce"))) {
    const other = verbs.find((v) => v !== "close" && v !== "reduce");
    if (other === "long" || other === "short") {
      explicitSide = other;
      verbs = verbs.filter((v) => v !== other);
    }
  }
  if (verbs.length !== 1) return clarify("more than one action");
  const action = verbs[0];

  if (mkts.length > 1) return clarify("more than one market");
  if (handles.length > 1) return clarify("more than one handle");
  if (levs.length > 1) return clarify("more than one leverage");
  if (money.length > 1) return clarify("more than one dollar amount");
  if (bare.length > 1) return clarify("more than one number");
  if (c.flags.has("ambiguous-number")) return clarify("number not clear");
  if (c.flags.has("percent")) return clarify("percent sizes are not supported; say a dollar amount");
  if (c.flags.has("base-size")) return clarify("say the size in dollars");

  const market = mkts[0];
  const handle = handles[0];
  let leverage = levs[0];
  let sizeUsd = money[0];

  if (bare.length === 1) {
    if (sizeUsd !== undefined) {
      // "long btc 5 100 dollars": a bare number next to a dollar amount is leverage only if nothing else claims it
      if (leverage !== undefined) return clarify("extra number");
      if (action === "long" || action === "short" || action === "copy" || action === "fade") leverage = bare[0];
      else return clarify("extra number");
    } else {
      sizeUsd = bare[0];
    }
  }
  if (sizeUsd !== undefined && (!(sizeUsd > 0) || sizeUsd > 1_000_000_000)) return clarify("size out of range");
  if (leverage !== undefined && (!(leverage >= 1) || leverage > 100)) return clarify("leverage out of range");

  let handleWord = handle;
  if ((action === "copy" || action === "fade") && !handleWord && c.unknown.length === 1 && /^[a-z0-9_]{1,20}$/.test(c.unknown[0])) {
    handleWord = c.unknown[0]; // "copy alex 25"
  } else if (c.unknown.length > 0) {
    return clarify(`didn't recognise: ${c.unknown.slice(0, 3).join(" ")}`);
  }

  const ticket: Ticket = { action };
  switch (action) {
    case "long":
    case "short": {
      if (!market) return clarify("which market?");
      if (handle) return clarify("handles go with copy or fade");
      if (leverage !== undefined && leverage > maxLeverage(market)) return clarify(`max leverage on ${market.base} is ${maxLeverage(market)}x`);
      ticket.marketId = market.id;
      ticket.side = action;
      if (leverage !== undefined) ticket.leverage = leverage;
      if (sizeUsd !== undefined) ticket.sizeUsd = sizeUsd;
      break;
    }
    case "buy":
    case "sell": {
      if (!market) return clarify("which token?");
      if (handle) return clarify("handles go with copy or fade");
      if (leverage !== undefined) return clarify("spot has no leverage; say long or short for perps");
      ticket.marketId = market.id;
      ticket.side = action;
      if (sizeUsd !== undefined) ticket.sizeUsd = sizeUsd;
      break;
    }
    case "close": {
      if (!market) return clarify("close which position?");
      if (handle || leverage !== undefined || sizeUsd !== undefined) return clarify("close takes only a market; use reduce for part of it");
      ticket.marketId = market.id;
      if (explicitSide) ticket.side = explicitSide;
      break;
    }
    case "reduce": {
      if (!market) return clarify("reduce which position?");
      if (handle || leverage !== undefined) return clarify("reduce takes a market and a dollar amount");
      ticket.marketId = market.id;
      if (explicitSide) ticket.side = explicitSide;
      if (sizeUsd !== undefined) ticket.sizeUsd = sizeUsd;
      break;
    }
    case "copy":
    case "fade": {
      if (!handleWord) return clarify(`${action} whose call? say "at" and their handle`);
      if (handleWord.length > 20) return clarify("handle too long");
      if (sizeUsd !== undefined && sizeUsd < params.minCopyUsd.value) return clarify(`minimum is $${params.minCopyUsd.value}`);
      if (market && leverage !== undefined && leverage > maxLeverage(market)) return clarify(`max leverage on ${market.base} is ${maxLeverage(market)}x`);
      ticket.handle = handleWord;
      if (market) ticket.marketId = market.id;
      if (leverage !== undefined) ticket.leverage = leverage;
      if (sizeUsd !== undefined) ticket.sizeUsd = sizeUsd;
      break;
    }
  }
  const checked = TicketSchema.safeParse(ticket);
  if (!checked.success) return clarify("ticket did not validate");
  return { ok: true, ticket: checked.data };
}

export default parseUtterance;
