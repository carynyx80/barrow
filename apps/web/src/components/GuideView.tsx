import Link from "next/link";
import type { ReactNode } from "react";
import { params } from "@squawk/config";
import { Custodial, NotAdvice, PageHead } from "./ui";

const windowMin = params.copyWindowSec.value / 60;
const lev = params.leverage;

interface Shot { src: string; w: number; h: number; alt: string; caption: string; wide?: boolean }
interface Step { id: string; title: string; body: ReactNode; shot: Shot; link?: { href: string; label: string } }

// Image sizes are CSS pixels; the files are saved at twice that for sharp screens.
const steps: Step[] = [
  {
    id: "connect", title: "Connect and sign in",
    body: <>
      <p>Press <b>Connect</b> at the top right and choose your wallet.</p>
      <p>Then pick <b>Sign in with wallet</b> and sign the message. Signing is free and moves no funds.</p>
    </>,
    shot: { src: "/guide/connect.webp", w: 412, h: 289, alt: "The Connect menu open with a wallet connected. Sign in with wallet is outlined in purple.", caption: "The Connect menu" },
  },
  {
    id: "deposit", title: "Deposit USDG",
    body: <>
      <p>Open <b>Portfolio</b>. Send USDG on Robinhood Chain to the Barrow company wallet shown there, from the wallet you signed in with.</p>
      <p>Your balance is credited once the transfer has the confirmations shown on the page. Send USDG only: other tokens are not credited.</p>
    </>,
    shot: { src: "/guide/deposit.webp", w: 748, h: 573, alt: "The Deposit panel with a QR code and the Barrow company wallet address outlined in purple, with Copy address and Explorer buttons.", caption: "Portfolio, Deposit" },
    link: { href: "/portfolio", label: "Open Portfolio" },
  },
  {
    id: "trade", title: "Pick a market and open a trade",
    body: <>
      <p>Choose a market on <b>Trade</b>. Pick Long or Short, set your margin and choose leverage, up to {lev.CRYPTO.base}× on crypto and {lev.EQUITY.base}× on stocks.</p>
      <p>Read the figures before you confirm: notional, the open fee and your liquidation price are all on the ticket.</p>
    </>,
    shot: { src: "/guide/ticket.webp", w: 408, h: 844, alt: "The BTC order form: side set to Long, 100 dollars of margin, 5× leverage, and the Check the figures list outlined in purple, showing notional, open fee and liquidation price.", caption: "The order form on Trade" },
    link: { href: "/trade/BTC-USD", label: "Open a ticket" },
  },
  {
    id: "call", title: "Post a call to your Gang",
    body: <>
      <p>Tick <b>Post to Gang</b> and choose the Gang before you confirm. When your trade fills, the call goes live with {windowMin}:00 on the clock.</p>
      <p>You earn 45% of the {params.copyFeeBps.value} bps copy fee on every copy and fade, paid to your balance after a 24 h hold.</p>
    </>,
    shot: { src: "/guide/post-call.webp", w: 408, h: 335, alt: "The Post to Gang box ticked, with The Floor chosen as the Gang, outlined above the Long BTC 5× button.", caption: "Post to Gang on the order form" },
    link: { href: "/gangs", label: "Find a Gang" },
  },
  {
    id: "copy", title: `Copy or Fade a call in its ${windowMin}:00 window`,
    body: <>
      <p>A live call shows the caller, the side and the time left. <b>Copy</b> takes the same side, <b>Fade</b> takes the other, at your own size from ${params.minCopyUsd.value}.</p>
      <p>You fill at the index price now, never at the caller&apos;s price. The card shows both so you can see the gap first.</p>
    </>,
    shot: { src: "/guide/copy-fade.webp", w: 800, h: 413, alt: "A live call card: Long ETH 4× by a Gang member with 2:54 left, the caller's fill next to yours, and the Copy and Fade buttons outlined.", caption: "A live call on the Floor" },
    link: { href: "/", label: "See the Floor" },
  },
  {
    id: "positions", title: "Track positions and close",
    body: <>
      <p><b>Portfolio</b> lists every open position with its entry, the live index, liquidation price and PnL.</p>
      <p>Press <b>Close</b> to settle at the index, or <b>+ Margin</b> to move your liquidation price further away.</p>
    </>,
    shot: { src: "/guide/positions.webp", w: 800, h: 167, alt: "The Open positions table with a BTC long at 5×, its entry, index, liquidation price, margin and PnL, and the Close and + Margin buttons outlined.", caption: "Portfolio, Open positions", wide: true },
  },
  {
    id: "withdraw", title: "Withdraw",
    body: <>
      <p>Enter an amount under <b>Withdraw</b> and request it. It is always paid to the address you signed in with.</p>
      <p>Small withdrawals are paid automatically; larger ones are reviewed by a person first. You can cancel while it is queued.</p>
    </>,
    shot: { src: "/guide/withdraw.webp", w: 528, h: 444, alt: "The Withdraw panel with 100 USDG entered, the address it pays to, and the Request withdrawal button outlined. A queued withdrawal with a Cancel button sits below.", caption: "Portfolio, Withdraw" },
  },
  {
    id: "proof", title: "Check proof of reserves",
    body: <>
      <p><b>Proof</b> sets the company wallet&apos;s live USDG balance next to everything Barrow owes its users.</p>
      <p>Open the wallet on the explorer and check the number yourself, any time.</p>
    </>,
    shot: { src: "/guide/proof.webp", w: 800, h: 499, alt: "The proof of reserves panel: a coverage ratio, the company wallet address, and bars comparing reserves with liabilities.", caption: "Proof of reserves, read live from Robinhood Chain" },
    link: { href: "/proof", label: "Open Proof" },
  },
];

function Figure({ shot, lead }: { shot: Shot; lead?: boolean }) {
  return (
    <figure className="gd-fig">
      <div className={`gd-frame ${shot.wide ? "gd-frame-wide" : ""}`} style={{ maxWidth: shot.w }} {...(shot.wide ? { tabIndex: 0, role: "region", "aria-label": `${shot.caption}, scrolls sideways on small screens` } : {})}>
        <img src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} loading={lead ? "eager" : "lazy"} decoding="async" />
      </div>
      <figcaption className="gd-cap">{shot.caption}</figcaption>
    </figure>
  );
}

export function GuideView() {
  return (
    <div className="wrap gd">
      <PageHead
        kicker="Start here"
        title="How to use Barrow"
        sub="Eight steps from your first sign in to your first withdrawal. Every picture is the real screen, shown with example accounts and amounts."
        right={<><Custodial /><NotAdvice /></>}
      />

      <figure className="gd-film">
        <div className="gd-film-box">
          <video controls playsInline preload="metadata" poster="/film/poster.jpg" src="/film/barrow.mp4" aria-label="Barrow in 60 seconds" title="Barrow in 60 seconds">
            <a href="/film/barrow.mp4">Watch Barrow in 60 seconds</a>
          </video>
        </div>
        <figcaption className="gd-cap">Barrow in 60 seconds</figcaption>
      </figure>

      <nav className="gd-toc" aria-label="Steps">
        <ol>
          {steps.map((s, i) => (
            <li key={s.id}><a href={`#${s.id}`}><span className="gd-toc-n" aria-hidden="true">{i + 1}</span>{s.title}</a></li>
          ))}
        </ol>
      </nav>

      <ol className="gd-steps">
        {steps.map((s, i) => (
          <li key={s.id} id={s.id} className="gd-step">
            <article aria-labelledby={`${s.id}-h`}>
              <div className="gd-text">
                <h2 id={`${s.id}-h`} className="gd-h"><span className="gd-n">{i + 1}</span><span>{s.title}</span></h2>
                <div className="gd-body">{s.body}</div>
                {s.link && <p className="gd-go"><Link className="xlink" href={s.link.href}>{s.link.label}</Link></p>}
              </div>
              <Figure shot={s.shot} lead={i === 0} />
            </article>
          </li>
        ))}
      </ol>

      <section className="gd-more" aria-labelledby="more-h">
        <h2 id="more-h" className="gd-more-h">Two shortcuts</h2>
        <div className="gd-more-cols">
          <article aria-labelledby="voice-h">
            <h3 id="voice-h">Voice orders</h3>
            <p>Press <kbd>/</kbd> to type an order, or hold <kbd>Space</kbd> to say one, like &ldquo;long btc 5x 100 dollars&rdquo;. Barrow fills in the ticket for you to review. Nothing is sent until you confirm.</p>
            <Figure shot={{ src: "/guide/voice.webp", w: 456, h: 419, alt: "The order bar at the top of the page with “long btc 5x 100 dollars” typed in, and the parsed ticket below it: open long, BTC, 5×, 100 USDG, with a button to review it on the ticket.", caption: "The order bar" }} />
          </article>
          <article aria-labelledby="agents-h">
            <h3 id="agents-h">Agents</h3>
            <p>Make a trade only key on <Link className="xlink" href="/agents">Agents</Link> for software that trades for you. It can place, close, copy and fade inside limits you set. It can never withdraw, and you can revoke it any time.</p>
            <Figure shot={{ src: "/guide/agents.webp", w: 532, h: 403, alt: "The Make a key panel on Agents, with the list of what a key can and can never do outlined: it can place, close, copy and fade, never withdraw, and expires within 30 days.", caption: "Agents, Make a key" }} />
          </article>
        </div>
      </section>

      <aside className="gd-end" aria-label="Before you trade">
        <p>Trading with leverage can lose your whole margin quickly, and copying a call carries the same risk as placing the trade yourself. Barrow holds your deposits in its company wallet.</p>
        <p className="gd-end-links">
          <Link className="btn" href="/docs/risk">Risk disclosure</Link>
          <Link className="btn" href="/docs/terms">Terms of use</Link>
        </p>
      </aside>
    </div>
  );
}
