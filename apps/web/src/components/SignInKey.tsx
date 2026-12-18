"use client";
import { useAccount } from "wagmi";
import { useMe, useSiwe } from "@/lib/auth";
import { openConnectMenu } from "@/lib/wallets";

/** One button that does the next needed step: connect, then sign in. */
export function SignInKey({ inline, block, label, onBrand }: { inline?: boolean; block?: boolean; label?: string; onBrand?: boolean }) {
  const { isConnected } = useAccount();
  const me = useMe();
  const { signIn, busy, error } = useSiwe();
  const cls = inline ? "linkbtn" : `btn ${onBrand ? "btn-onbrand" : "btn-primary"} ${block ? "btn-block" : "btn-sm"}`;
  if (!isConnected) {
    return <button className={cls} onClick={openConnectMenu}>Connect wallet</button>;
  }
  return (
    <>
      <button className={cls} disabled={busy || me.isError} onClick={() => void signIn()}>{me.isError ? "Sign-in unavailable, try again shortly" : busy ? "Check your wallet…" : label ?? "Sign in with wallet"}</button>
      {error && !inline && <p className="note bad" role="alert">{error}</p>}
    </>
  );
}
