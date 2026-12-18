"use client";
import { useConnect, type Connector } from "wagmi";

export interface WalletOption { connector: Connector; name: string; icon?: string; hint?: string }

/**
 * The wallets worth showing, one row each. Wallets that announce themselves (EIP-6963) come with their own name and
 * icon, so the generic "injected" entry is only kept when nothing announced itself. Duplicates by name are dropped.
 */
export function useWallets(): WalletOption[] {
  const { connectors } = useConnect();
  const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  const out: WalletOption[] = [];
  const seen = new Set<string>();
  for (const c of connectors) {
    if (c.id === "injected" && announced.length > 0) continue;
    const name = c.id === "injected" ? "Browser wallet" : c.type === "walletConnect" ? "WalletConnect" : c.name;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ connector: c, name, icon: c.icon, hint: c.type === "walletConnect" ? "Scan with a phone wallet" : undefined });
  }
  return out;
}

/** Ask the header wallet menu to open (used by "Connect wallet" buttons elsewhere on the page). */
export const OPEN_CONNECT = "barrow:open-connect";
export const openConnectMenu = () => window.dispatchEvent(new Event(OPEN_CONNECT));
