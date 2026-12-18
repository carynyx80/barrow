"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { robinhoodChain } from "@squawk/config";
import { useMe, useSiwe } from "@/lib/auth";
import { short } from "@/lib/format";
import { Icon } from "./Icon";
import { OPEN_CONNECT, useWallets } from "@/lib/wallets";

function useClickAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open, close]);
  return ref;
}

export function NetworkBadge() {
  const { isConnected, chainId } = useAccount();
  const { switchChain, isPending } = useSwitchChain();
  const wrong = isConnected && chainId !== robinhoodChain.id;
  if (wrong)
    return (
      <button className="netb wrong" onClick={() => switchChain({ chainId: robinhoodChain.id })} disabled={isPending}>
        <i />{isPending ? "Switching…" : "Switch to Robinhood Chain"}
      </button>
    );
  return <span className="netb" title={`Chain ${robinhoodChain.id}`}><i />{robinhoodChain.name}</span>;
}

export function ConnectPill() {
  const { address, isConnected, chainId } = useAccount();
  const { connect, isPending, error, variables } = useConnect();
  const wallets = useWallets();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const me = useMe();
  const { signIn, signOut, busy, error: siweError } = useSiwe();
  const [open, setOpen] = useState(false);
  const ref = useClickAway(open, () => setOpen(false));
  const [hasInjected, setHasInjected] = useState(true);
  useEffect(() => { setHasInjected(typeof window !== "undefined" && !!(window as unknown as { ethereum?: unknown }).ethereum); }, []);
  const signedIn = !!me.data && !!address && me.data.address.toLowerCase() === address.toLowerCase();

  // Other "Connect wallet" buttons open this menu, so there is one place to pick a wallet.
  useEffect(() => {
    const h = () => { setOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); };
    window.addEventListener(OPEN_CONNECT, h);
    return () => window.removeEventListener(OPEN_CONNECT, h);
  }, []);

  // Connect and sign in are one step for the person: once the wallet connects, ask for the signature straight away.
  const [autoSign, setAutoSign] = useState(false);
  useEffect(() => {
    if (!autoSign || !address || busy) return;
    if (signedIn || me.isError || me.isLoading) { if (signedIn) setOpen(false); if (signedIn || me.isError) setAutoSign(false); return; }
    setAutoSign(false);
    void signIn().then((ok) => { if (ok) setOpen(false); });
  }, [autoSign, address, busy, signedIn, me.isError, me.isLoading, signIn]);

  return (
    <div className="dd-wrap" ref={ref}>
      <button className={`connect ${isConnected ? "on" : ""}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={isConnected ? undefined : "Connect wallet"}>
        {isConnected ? <span className="mono">{signedIn && me.data?.handle ? `@${me.data.handle}` : short(address, 5, 4)}</span> : <><span className="hide-sm">Connect</span><Icon className="show-sm" name="wallet" size={18} /></>}
      </button>
      {open && (
        <div className="dd-menu" role="menu">
          {!isConnected ? (
            <>
              <div className="dd-h">Connect a wallet</div>
              {wallets.map((w) => {
                const opening = isPending && variables && "connector" in variables && (variables.connector as { uid?: string }).uid === w.connector.uid;
                return (
                  <button key={w.connector.uid} className="dd-item wallet" role="menuitem" disabled={isPending || (w.connector.id === "injected" && !hasInjected)}
                    onClick={() => { setAutoSign(true); connect({ connector: w.connector, chainId: robinhoodChain.id }, { onError: () => setAutoSign(false) }); }}>
                    {w.icon ? <img className="wl-ic" src={w.icon} alt="" width={22} height={22} /> : <span className="wl-ic"><Icon name="wallet" size={16} /></span>}
                    <span className="wl-n">{w.name}{w.hint && <small>{w.hint}</small>}</span>
                    {opening && <span className="wl-s">Opening…</span>}
                  </button>
                );
              })}
              {!hasInjected && <p className="dd-note">No browser wallet found. Install one, or use a wallet app's built-in browser.</p>}
              {error && <p className="dd-note bad">{error.message.split("\n")[0]}</p>}
              <p className="dd-fine">Pick your wallet, then approve one free signature to sign in. It moves no funds. Deposits you send are held in Barrow&apos;s company wallet.</p>
            </>
          ) : (
            <>
              <div className="dd-h mono">{short(address, 8, 6)}</div>
              {chainId !== robinhoodChain.id && (
                <button className="dd-item warn" onClick={() => switchChain({ chainId: robinhoodChain.id })}>Switch to {robinhoodChain.name}</button>
              )}
              {signedIn ? (
                <>
                  <div className="dd-row"><span>Signed in</span><b>{me.data?.handle ? `@${me.data.handle}` : short(me.data?.address)}</b></div>
                  <button className="dd-item" onClick={() => void signOut()}>Sign out</button>
                </>
              ) : me.isError ? (
                <p className="dd-note">Sign-in is unavailable for a moment. Try again shortly.</p>
              ) : (
                <button className="dd-item hot" onClick={() => void signIn()} disabled={busy}>{busy ? "Check your wallet…" : "Sign in with wallet"}</button>
              )}
              {siweError && <p className="dd-note bad">{siweError}</p>}
              <Link className="dd-item" href="/portfolio" onClick={() => setOpen(false)}>Account desk · deposit &amp; withdraw</Link>
              <button className="dd-item" onClick={() => { disconnect(); setOpen(false); }}>Disconnect</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
