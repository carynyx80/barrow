/** Pure evaluation helpers for the health job (unit-tested; no I/O). */
export type Status = "ok" | "warn" | "fail";
export interface Result { name: string; status: Status; detail: string }

export const fmtUsdg = (micro: bigint) => {
  const neg = micro < 0n;
  const a = neg ? -micro : micro;
  return `${neg ? "-" : ""}${a / 1_000_000n}.${(a % 1_000_000n).toString().padStart(6, "0")}`;
};

export function solvency(onchainMicro: bigint, liabilitiesMicro: bigint): Result {
  const gap = onchainMicro - liabilitiesMicro;
  return {
    name: "solvency",
    status: gap >= 0n ? "ok" : "fail",
    detail: `company + payout wallets hold ${fmtUsdg(onchainMicro)} USDG; users are owed ${fmtUsdg(liabilitiesMicro)} USDG (${gap >= 0n ? "surplus" : "SHORTFALL"} ${fmtUsdg(gap < 0n ? -gap : gap)})`,
  };
}

export function depositWatcher(cursor: { block: bigint; updatedAt: Date } | null, head: bigint | null, now: number, maxStaleMin: number, maxLagBlocks = 20_000n): Result {
  if (!cursor) return { name: "deposit-watcher", status: "fail", detail: "no deposit cursor in the database: the watcher has never run" };
  const ageMin = (now - cursor.updatedAt.getTime()) / 60_000;
  const lag = head !== null ? head - cursor.block : null;
  const detail = `cursor block ${cursor.block}, last advanced ${ageMin.toFixed(1)} min ago${lag !== null ? `, ${lag} blocks behind head` : ""}`;
  const status: Status = ageMin > maxStaleMin ? "fail" : lag !== null && lag > maxLagBlocks ? "warn" : "ok";
  return { name: "deposit-watcher", status, detail };
}

export function decideAlert(prev: { status: Status; lastAlertAt: Date | null } | null, cur: Status, now: number, realertMin: number): "alert" | "recovered" | "none" {
  const was = prev?.status ?? "ok";
  if (cur === "ok") return was !== "ok" ? "recovered" : "none";
  if (cur !== was) return "alert";
  const last = prev?.lastAlertAt?.getTime() ?? 0;
  return now - last >= realertMin * 60_000 ? "alert" : "none";
}
