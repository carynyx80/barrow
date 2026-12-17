import { defineChain } from "viem";
import { robinhoodChain } from "@squawk/config";

export const rhChain = (rpcUrl: string, explorer: string) =>
  defineChain({
    id: robinhoodChain.id,
    name: robinhoodChain.name,
    nativeCurrency: robinhoodChain.nativeCurrency,
    rpcUrls: { default: { http: [rpcUrl || robinhoodChain.rpcPrimary] } },
    blockExplorers: { default: { name: "Blockscout", url: explorer || robinhoodChain.explorer } },
    contracts: { multicall3: { address: robinhoodChain.multicall3 } },
  });
