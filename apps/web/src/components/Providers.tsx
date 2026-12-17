"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { createConfig, http, WagmiProvider, type CreateConnectorFn } from "wagmi";
import { injected, walletConnect } from "wagmi/connectors";
import { rhChain } from "@/lib/chain";
import { runtime } from "@/lib/runtime";
import { PrefsProvider } from "@/lib/prefs";
import { WsProvider } from "@/lib/ws";
import { ToastProvider } from "./Toast";

function makeWagmi() {
  const rt = runtime();
  const chain = rhChain(rt.rpcUrl, rt.explorer);
  const connectors: CreateConnectorFn[] = [injected({ shimDisconnect: true })];
  if (rt.wcProjectId && typeof window !== "undefined") {
    connectors.push(walletConnect({
      projectId: rt.wcProjectId,
      showQrModal: true,
      metadata: { name: "Squawk", description: "Social trading floor", url: window.location.origin, icons: [`${window.location.origin}/brand/mark.svg`] },
    }));
  }
  return createConfig({ chains: [chain], connectors, transports: { [chain.id]: http(chain.rpcUrls.default.http[0]) }, ssr: true });
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, staleTime: 10_000 } } }));
  const [wagmi] = useState(makeWagmi);
  return (
    <WagmiProvider config={wagmi}>
      <QueryClientProvider client={qc}>
        <PrefsProvider>
          <WsProvider><MotionConfig reducedMotion="user"><ToastProvider>{children}</ToastProvider></MotionConfig></WsProvider>
        </PrefsProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
