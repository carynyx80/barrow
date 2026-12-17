import { describe, expect, it } from "vitest";
import { parseUtterance, ParseResultSchema, type Ticket } from "../src/index";

type Vec = [string, Ticket | "clarify" | "no-match"];

const vectors: Vec[] = [
  // spec examples
  ["long BTC 5x 100 dollars", { action: "long", marketId: "BTC-USD", side: "long", leverage: 5, sizeUsd: 100 }],
  ["fade at alex 25", { action: "fade", handle: "alex", sizeUsd: 25 }],
  ["close my NVDA", { action: "close", marketId: "NVDA-USD" }],
  // perps
  ["long bitcoin five times a hundred dollars", { action: "long", marketId: "BTC-USD", side: "long", leverage: 5, sizeUsd: 100 }],
  ["short eth 10x $250", { action: "short", marketId: "ETH-USD", side: "short", leverage: 10, sizeUsd: 250 }],
  ["Short ethereum, 3 times leverage, 50 bucks.", { action: "short", marketId: "ETH-USD", side: "short", leverage: 3, sizeUsd: 50 }],
  ["go long tesla 2x 1,000 dollars", { action: "long", marketId: "TSLA-USD", side: "long", leverage: 2, sizeUsd: 1000 }],
  ["long nvidia x3 two hundred fifty dollars", { action: "long", marketId: "NVDA-USD", side: "long", leverage: 3, sizeUsd: 250 }],
  ["long spy leverage 2 $75", { action: "long", marketId: "SPY-USD", side: "long", leverage: 2, sizeUsd: 75 }],
  ["short the s&p 500 4x 100 usd", { action: "short", marketId: "SPY-USD", side: "short", leverage: 4, sizeUsd: 100 }],
  ["long nasdaq 100 three x $40", { action: "long", marketId: "QQQ-USD", side: "long", leverage: 3, sizeUsd: 40 }],
  ["long btc 1.5k", { action: "long", marketId: "BTC-USD", side: "long", sizeUsd: 1500 }],
  ["long btc two grand 20x", { action: "long", marketId: "BTC-USD", side: "long", leverage: 20, sizeUsd: 2000 }],
  ["short silver 2x 60", { action: "short", marketId: "SILVER-USD", side: "short", leverage: 2, sizeUsd: 60 }],
  ["long oil", { action: "long", marketId: "OIL-USD", side: "long" }],
  ["long eth 12.5x 100 dollars", { action: "long", marketId: "ETH-USD", side: "long", leverage: 12.5, sizeUsd: 100 }],
  ["long micro strategy 2x one hundred and fifty dollars", { action: "long", marketId: "MSTR-USD", side: "long", leverage: 2, sizeUsd: 150 }],
  ["long btc 5 x $100", { action: "long", marketId: "BTC-USD", side: "long", leverage: 5, sizeUsd: 100 }],
  ["um long btc 10x a grand", { action: "long", marketId: "BTC-USD", side: "long", leverage: 10, sizeUsd: 1000 }],
  ["long gold 2x 100", { action: "long", marketId: "GOLD-USD", side: "long", leverage: 2, sizeUsd: 100 }],
  // spot
  ["buy 100 dollars of eth", { action: "buy", marketId: "ETH-USD", side: "buy", sizeUsd: 100 }],
  ["buy apple $20", { action: "buy", marketId: "AAPL-USD", side: "buy", sizeUsd: 20 }],
  ["sell coin fifty dollars", { action: "sell", marketId: "COIN-USD", side: "sell", sizeUsd: 50 }],
  ["purchase tesla 30", { action: "buy", marketId: "TSLA-USD", side: "buy", sizeUsd: 30 }],
  // close / reduce
  ["close btc", { action: "close", marketId: "BTC-USD" }],
  ["exit my ether position", { action: "close", marketId: "ETH-USD" }],
  ["close my btc long", { action: "close", marketId: "BTC-USD", side: "long" }],
  ["reduce eth by 200 dollars", { action: "reduce", marketId: "ETH-USD", sizeUsd: 200 }],
  ["trim my short tesla 50", { action: "reduce", marketId: "TSLA-USD", side: "short", sizeUsd: 50 }],
  // copy / fade
  ["copy @alex", { action: "copy", handle: "alex" }],
  ["copy at alex 25 dollars", { action: "copy", handle: "alex", sizeUsd: 25 }],
  ["copy alex 40", { action: "copy", handle: "alex", sizeUsd: 40 }],
  ["fade @sam_99 $15 3x", { action: "fade", handle: "sam_99", leverage: 3, sizeUsd: 15 }],
  ["copy at jo btc 50 2x", { action: "copy", handle: "jo", marketId: "BTC-USD", leverage: 2, sizeUsd: 50 }],
  ["fade at maya twenty dollars", { action: "fade", handle: "maya", sizeUsd: 20 }],
  // cancel
  ["cancel", { action: "cancel" }],
  ["never mind", { action: "cancel" }],
  ["cancel that order", { action: "cancel" }],
  // clarify
  ["long", "clarify"],
  ["long 5x 100 dollars", "clarify"],
  ["long dogecoin 5x", "clarify"],
  ["long btc and eth 5x", "clarify"],
  ["long btc 50x 100 dollars", "clarify"], // over 25x hard bound
  ["long tesla 10x 100", "clarify"], // equity hard bound 5x
  ["long btc 5x 3x", "clarify"],
  ["long eth 0.1 eth", "clarify"], // base-unit size
  ["buy 0.5 btc", "clarify"],
  ["buy eth 3x", "clarify"], // spot has no leverage
  ["long buy btc", "clarify"],
  ["close", "clarify"],
  ["close btc 100 dollars", "clarify"],
  ["copy", "clarify"],
  ["fade 25", "clarify"],
  ["copy @alex 5", "clarify"], // below $10 minimum
  ["copy @alex @sam", "clarify"],
  ["long btc one fifty", "clarify"], // ambiguous number
  ["reduce btc 50 percent", "clarify"],
  ["btc 5x", "clarify"], // no verb
  ["long btc at alex", "clarify"],
  ["long btc 100 dollars 200 dollars", "clarify"],
  ["cancel long btc", "clarify"],
  ["long btc 0x", "clarify"],
  // no-match
  ["", "no-match"],
  ["hello there", "no-match"],
  ["what's the weather", "no-match"],
];

describe("voice grammar vectors", () => {
  it("has at least 40 vectors", () => {
    expect(vectors.length).toBeGreaterThanOrEqual(40);
  });
  for (const [utterance, expected] of vectors) {
    it(JSON.stringify(utterance), () => {
      const r = parseUtterance(utterance);
      expect(ParseResultSchema.safeParse(r).success).toBe(true);
      if (expected === "clarify" || expected === "no-match") {
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toBe(expected);
      } else {
        expect(r).toEqual({ ok: true, ticket: expected });
      }
    });
  }
  it("is deterministic", () => {
    const a = parseUtterance("long btc 5x 100 dollars");
    const b = parseUtterance("long btc 5x 100 dollars");
    expect(a).toEqual(b);
  });
});
