"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useAccount, useSignMessage } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { robinhoodChain } from "@squawk/config";
import { api, ApiError, post } from "./api";

export interface Me { address: string; handle: string | null }

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try { return await api<Me>("/v1/auth/me"); }
      catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; }
    },
    retry: 0,
    staleTime: 60_000,
  });
}

export function useSiwe() {
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = useCallback(async () => {
    if (!address) { setError("Connect a wallet first."); return null; }
    setBusy(true); setError(null);
    try {
      const { nonce } = await api<{ nonce: string }>("/v1/auth/nonce");
      const message = createSiweMessage({
        domain: window.location.host,
        address,
        statement: "Sign in to Squawk. This signature costs nothing and moves no funds.",
        uri: window.location.origin,
        version: "1",
        chainId: robinhoodChain.id,
        nonce,
        issuedAt: new Date(),
      });
      const signature = await signMessageAsync({ message });
      const me = await post<Me>("/v1/auth/verify", { message, signature });
      qc.setQueryData(["me"], me);
      return me;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sign-in failed.";
      setError(/reject|denied/i.test(msg) ? "Signature declined." : msg.split("\n")[0]);
      return null;
    } finally {
      setBusy(false);
    }
  }, [address, signMessageAsync, qc]);

  const signOut = useCallback(async () => {
    try { await post("/v1/auth/logout"); } catch { /* session already gone */ }
    qc.setQueryData(["me"], null);
  }, [qc]);

  return { signIn, signOut, busy, error };
}
