"use client";
import { useAccount, useConnect } from "wagmi";
import { robinhoodChain } from "@squawk/config";
import { useMe, useSiwe } from "@/lib/auth";

/** One button that does the next needed step: connect, then sign in. */
export function SignInKey({ inline, block, label, onBrand }: { inline?: boolean; block?: boolean; label?: string; onBrand?: boolean }) {
  const { isConnected } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const me = useMe();
  const { signIn, busy, error } = useSiwe();
  const cls = inline ? "linkbtn" : `btn ${onBrand ? "btn-onbrand" : "btn-primary"} ${block ? "btn-block" : "btn-sm"}`;
  if (!isConnected) {
    const c = connectors[0];
    return <button className={cls} disabled={!c || isPending} onClick={() => c && connect({ connector: c, chainId: robinhoodChain.id })}>{isPending ? "Opening wallet…" : "Connect wallet"}</button>;
  }
  return (
    <>
      <button className={cls} disabled={busy || me.isError} onClick={() => void signIn()}>{me.isError ? "Sign-in unavailable, try again shortly" : busy ? "Check your wallet…" : label ?? "Sign in with wallet"}</button>
      {error && !inline && <p className="note bad" role="alert">{error}</p>}
    </>
  );
}
