"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, feeTotal, fillPrice, post, type CloseResult, type OrderBody, type OrderResult } from "./api";
import { audio } from "./audio";
import { fmtPrice, pair } from "./format";
import { signedUsdg, usdg } from "./account";
import { useToast } from "@/components/Toast";

/** Server refusals, said plainly. Unknown messages pass through untouched. */
export function orderError(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : "Order failed.";
  if (e.status === 0) return "API offline. Nothing was sent.";
  if (e.status === 401) return "Sign in with your wallet first.";
  const m = e.message;
  const rules: [RegExp, string][] = [
    [/reserve/i, "House reserves too low for this size right now. Try a smaller order."],
    [/close[-_ ]?only/i, "This market is close-only: you can close positions but not open new ones."],
    [/gated/i, "This market is gated. It has no verified feed, so nothing can open."],
    [/leverage/i, m.includes("×") || /\d/.test(m) ? m : "Leverage is above the cap for this market."],
    [/insufficient|balance/i, "Not enough free balance. Deposit USDG on the Portfolio page."],
    [/window/i, "The copy window has closed."],
    [/self/i, "You can't copy or fade your own call."],
    [/stale|feed/i, "The price feed is stale, so opening is paused."],
    [/skew|premium/i, "This size moves the price past the market's bound. Lower the size."],
    [/open interest|oi cap/i, "Open interest cap reached on this market."],
  ];
  for (const [r, t] of rules) if (r.test(m)) return t;
  return m;
}

export function usePlaceOrder() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (b: OrderBody) => post<OrderResult>("/v1/orders", b),
    onSuccess: (r, b) => {
      audio.play("clack");
      const kind = b.kind === "copy" ? "COPY" : b.kind === "fade" ? "FADE" : b.spot ? "SPOT" : "OPEN";
      toast.push({
        tone: "fill", code: `FILL · ${kind}`,
        title: <>{b.spot ? "BOUGHT" : b.side.toUpperCase()} {pair(b.marketId)}{!b.spot && <> · {b.leverage}×</>}</>,
        lines: [["Fill", fmtPrice(fillPrice(r.fill), { max: 4 }) || "at index"], ["Margin", `${usdg(r.position.margin)} USDG`], ["Fee", `${usdg(feeTotal(r.fee), 4)} USDG`], ...(r.call ? [["Call", "posted · 3:00 on the clock"] as [string, string]] : [])],
        foot: "Settled on Barrow's books at the index",
      });
      void qc.invalidateQueries({ queryKey: ["positions"] });
      void qc.invalidateQueries({ queryKey: ["account"] });
      if (r.call || b.callId) void qc.invalidateQueries({ queryKey: ["calls"] });
    },
    onError: () => audio.play("warn"),
  });
}

export function useClosePosition() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, fraction }: { id: string; fraction?: number; label?: string }) => post<CloseResult>(`/v1/positions/${encodeURIComponent(id)}/close`, fraction && fraction < 1 ? { fraction } : {}),
    onSuccess: (r, v) => {
      audio.play("clack");
      const pnl = Number(r.pnl);
      toast.push({
        tone: pnl >= 0 ? "ok" : "bad", code: v.fraction && v.fraction < 1 ? `CLOSE · ${Math.round(v.fraction * 100)}%` : "CLOSE",
        title: <>{v.label ?? pair(r.position.marketId)} · <span className={pnl >= 0 ? "t-ok" : "t-bad"}>{signedUsdg(r.pnl)} USDG</span></>,
        lines: [...(r.exitPrice ? [["Exit fill", fmtPrice(r.exitPrice, { max: 4 })] as [string, string]] : []), ["Fee", `${usdg(r.fee, 4)} USDG`], ...(r.funding && Number(r.funding) !== 0 ? [["Funding", `${signedUsdg(r.funding, 4)} USDG`] as [string, string]] : []), ["Status", r.position.status]],
        foot: "Exit fill pegged to the index",
      });
      void qc.invalidateQueries({ queryKey: ["positions"] });
      void qc.invalidateQueries({ queryKey: ["account"] });
    },
    onError: () => audio.play("warn"),
  });
}

export function useAddMargin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: string }) => post(`/v1/positions/${encodeURIComponent(id)}/margin`, { amount }),
    onSuccess: () => { audio.play("copy"); void qc.invalidateQueries({ queryKey: ["positions"] }); void qc.invalidateQueries({ queryKey: ["account"] }); },
    onError: () => audio.play("warn"),
  });
}
