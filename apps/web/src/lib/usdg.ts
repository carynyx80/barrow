"use client";
import { useCallback, useState } from "react";
import { erc20Abi, parseUnits, type Hash } from "viem";
import { useAccount, useConfig, useSwitchChain, useWriteContract } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { robinhoodChain, tokens } from "@squawk/config";

export const USDG = tokens.find((t) => t.symbol === "USDG")!;

export type SendPhase = "idle" | "switching" | "signing" | "mining" | "done" | "error";

/** USDG.transfer(to, amount) on Robinhood Chain from the connected wallet. Switches chain first if needed. */
export function useUsdgTransfer() {
  const { chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const config = useConfig();
  const [phase, setPhase] = useState<SendPhase>("idle");
  const [hash, setHash] = useState<Hash | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(async (to: `0x${string}`, amount: string, opts: { waitReceipt?: boolean } = {}) => {
    setError(null); setHash(null);
    try {
      if (!/^\d+(\.\d{1,6})?$/.test(amount.trim())) throw new Error("Enter an amount with up to 6 decimals.");
      const value = parseUnits(amount.trim(), USDG.decimals);
      if (value <= 0n) throw new Error("Amount must be above zero.");
      if (chainId !== robinhoodChain.id) { setPhase("switching"); await switchChainAsync({ chainId: robinhoodChain.id }); }
      setPhase("signing");
      const h = await writeContractAsync({ address: USDG.address, abi: erc20Abi, functionName: "transfer", args: [to, value], chainId: robinhoodChain.id });
      setHash(h);
      if (opts.waitReceipt) {
        setPhase("mining");
        const r = await waitForTransactionReceipt(config, { hash: h, chainId: robinhoodChain.id });
        if (r.status !== "success") throw new Error("The transfer reverted on chain.");
      }
      setPhase("done");
      return h;
    } catch (e) {
      const m = e instanceof Error ? e.message : "Transfer failed.";
      setError(/reject|denied/i.test(m) ? "You declined in your wallet." : m.split("\n")[0]);
      setPhase("error");
      return null;
    }
  }, [chainId, switchChainAsync, writeContractAsync, config]);

  const reset = useCallback(() => { setPhase("idle"); setHash(null); setError(null); }, []);
  return { send, phase, hash, error, reset };
}
