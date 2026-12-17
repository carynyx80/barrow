"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { companyWallet } from "@squawk/config";
import { api, type AccountData, type AdminOverview, type DepositInfo, type Position, type Reserves } from "./api";
import { useSignedIn } from "./auth";
import { useWsEvent } from "./ws";

/** USDG values arrive as decimal strings with 6 decimals. Display only; never do money math on floats server-side. */
export const usdg = (v: string | number | null | undefined, digits = 2) => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, n !== 0 && Math.abs(n) < 1 ? 4 : digits) });
};
export const signedUsdg = (v: string | number | null | undefined, digits = 2) => {
  const n = Number(v);
  if (v === null || v === undefined || v === "" || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${usdg(Math.abs(n), digits)}`;
};
export const isCompany = (a?: string | null, wallet: string = companyWallet) => !!a && a.toLowerCase() === wallet.toLowerCase();

/** The company wallet as the API reports it (falls back to @squawk/config). The API enforces admin rights itself. */
export function useCompanyWallet() {
  const info = useDepositInfo();
  return (info.data?.companyWallet ?? companyWallet).toLowerCase();
}

export function useAccountData() {
  const { signedIn, address } = useSignedIn();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["account", address?.toLowerCase()],
    queryFn: () => api<AccountData>("/v1/account"),
    enabled: signedIn,
    refetchInterval: 20_000,
    retry: 1,
  });
  useWsEvent((e) => {
    if (e.t === "balance") {
      qc.setQueryData<AccountData>(["account", address?.toLowerCase()], (o) => (o ? { ...o, balance: e.balance, held: e.held } : o));
    } else if (e.t === "deposit") {
      qc.setQueryData<AccountData>(["account", address?.toLowerCase()], (o) => {
        if (!o) return o;
        const rest = o.deposits.filter((d) => d.id !== e.deposit.id);
        return { ...o, deposits: [e.deposit, ...rest] };
      });
      if (e.deposit.status === "credited") void qc.invalidateQueries({ queryKey: ["account"] });
    }
  });
  return { ...q, signedIn };
}

export function usePositions(status: "open" | "closed" = "open") {
  const { signedIn, address } = useSignedIn();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["positions", address?.toLowerCase(), status],
    queryFn: () => api<{ positions: Position[] }>(`/v1/positions?status=${status}`),
    enabled: signedIn,
    refetchInterval: status === "open" ? 15_000 : 60_000,
    retry: 1,
  });
  useWsEvent((e) => {
    if (e.t !== "position") return;
    const p = e.position;
    qc.setQueryData<{ positions: Position[] }>(["positions", address?.toLowerCase(), "open"], (o) => {
      if (!o) return o;
      const rest = o.positions.filter((x) => x.id !== p.id);
      return { positions: p.status === "open" ? [p, ...rest] : rest };
    });
    if (p.status !== "open") void qc.invalidateQueries({ queryKey: ["positions", address?.toLowerCase(), "closed"] });
  });
  return { ...q, signedIn };
}

export function useDepositInfo() {
  return useQuery({ queryKey: ["deposit-info"], queryFn: () => api<DepositInfo>("/v1/deposit-info"), staleTime: 300_000, retry: 1 });
}

export function useReserves() {
  return useQuery({ queryKey: ["reserves"], queryFn: () => api<Reserves>("/v1/reserves", { timeoutMs: 15_000 }), refetchInterval: 60_000, retry: 1 });
}

export function useAdminOverview(enabled: boolean) {
  return useQuery({ queryKey: ["admin-overview"], queryFn: () => api<AdminOverview>("/v1/admin/overview"), enabled, refetchInterval: 30_000, retry: 0 });
}
