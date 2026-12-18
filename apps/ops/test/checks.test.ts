import { describe, expect, it } from "vitest";
import { decideAlert, depositWatcher, fmtUsdg, solvency } from "../src/checks";
import { expired } from "../src/s3";

const now = Date.UTC(2026, 11, 18, 12);
const day = 86_400_000;

describe("solvency", () => {
  it("passes when the wallet covers user balances", () => {
    expect(solvency(5_000_000n, 5_000_000n).status).toBe("ok");
    expect(solvency(0n, 0n).status).toBe("ok");
  });
  it("fails on any shortfall and reports it", () => {
    const r = solvency(1_000_000n, 1_000_001n);
    expect(r.status).toBe("fail");
    expect(r.detail).toContain("SHORTFALL 0.000001");
  });
  it("formats micro-USDG", () => expect(fmtUsdg(-12_345_678n)).toBe("-12.345678"));
});

describe("deposit watcher", () => {
  it("fails with no cursor", () => expect(depositWatcher(null, 100n, now, 10).status).toBe("fail"));
  it("fails when stale", () => expect(depositWatcher({ block: 90n, updatedAt: new Date(now - 11 * 60_000) }, 100n, now, 10).status).toBe("fail"));
  it("warns when far behind head", () => expect(depositWatcher({ block: 1n, updatedAt: new Date(now) }, 50_000n, now, 10).status).toBe("warn"));
  it("passes when fresh", () => expect(depositWatcher({ block: 90n, updatedAt: new Date(now - 60_000) }, 100n, now, 10).detail).toContain("10 blocks behind"));
});

describe("alert dedupe", () => {
  it("alerts on first failure, then waits, then re-alerts", () => {
    expect(decideAlert(null, "fail", now, 60)).toBe("alert");
    expect(decideAlert({ status: "fail", lastAlertAt: new Date(now - 5 * 60_000) }, "fail", now, 60)).toBe("none");
    expect(decideAlert({ status: "fail", lastAlertAt: new Date(now - 61 * 60_000) }, "fail", now, 60)).toBe("alert");
  });
  it("alerts on escalation and announces recovery", () => {
    expect(decideAlert({ status: "warn", lastAlertAt: new Date(now) }, "fail", now, 60)).toBe("alert");
    expect(decideAlert({ status: "fail", lastAlertAt: new Date(now) }, "ok", now, 60)).toBe("recovered");
    expect(decideAlert({ status: "ok", lastAlertAt: null }, "ok", now, 60)).toBe("none");
  });
});

describe("backup retention", () => {
  const obj = (k: string, ageDays: number) => ({ Key: k, LastModified: new Date(now - ageDays * day) });
  it("deletes only past retention and always keeps the newest N", () => {
    const objs = [obj("a", 1), obj("b", 10), obj("c", 15), obj("d", 20)];
    expect(expired(objs, now, 14, 3).map((o) => o.Key)).toEqual(["d"]);
    expect(expired([obj("x", 30), obj("y", 40)], now, 14, 3)).toEqual([]);
  });
});
