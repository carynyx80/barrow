import type { ReactNode } from "react";
import { companyWallet, params } from "@squawk/config";

export interface Doc { slug: string; title: string; blurb: string; body: ReactNode }

const lev = params.leverage;
const wallet = companyWallet;

const trustRows: [string, string, string, string][] = [
  ["Your deposited USDG", "Barrow: held in the company wallet " + wallet, "Barrow is hacked, loses the key, or fails", "One published wallet. Proof of reserves compares its live USDG balance with what is owed, on /proof."],
  ["Your balance and positions", "Barrow's off-chain ledger (Postgres)", "A bug or a bad entry in the ledger", "Every deposit, fill, fee and payout is a ledger row with a time and, where money moves on chain, a transaction hash."],
  ["The other side of your trade", "The house: Barrow is the counterparty", "Traders win more than the house holds", "Profit is capped per position and reserved at open. New risk is refused when reserved profit would not fit in free reserves."],
  ["Withdrawals", "Barrow staff review each one, then pay from the company wallet", "Delay, or a withdrawal is refused", "Pays only to the address you signed in with. You can cancel while queued. Rejections return funds and show the reason."],
  ["Prices", "Chainlink feeds on Robinhood Chain", "Stale or paused feed", "The market goes close-only: no new risk. Unrealized PnL and liquidations use the index; fills are pegged to it."],
  ["Agent API keys", "You create and revoke them; Barrow stores a hash", "A key leaks", "Trade-only: per-order, leverage, daily-loss and market limits. Never withdrawals. Revoke from /agents."],
  ["USDG", "Paxos (issuer, can freeze)", "Freeze or depeg", "Deposits are credited only for the real USDG contract. Look-alike tokens are never credited."],
  ["Gang chat, streams", "Barrow servers", "Moderation, outages", "Chat is not a source of truth: call cards come from the ledger."],
  ["AI panel", "Third-party models", "Wrong or biased output", "Labeled Not advice. Never places orders on its own."],
];

export const docs: Doc[] = [
  {
    slug: "why", title: "Why Barrow", blurb: "Why the call, the trade and the receipt belong in one place.",
    body: <>
      <p>Trading is already social. People trade off calls in group chats and on streams. But the call, the trade and the payout live in different apps, the proof is a screenshot, and copying someone means trusting their word.</p>
      <p>Barrow puts all three on one floor. A call is recorded the moment the caller&apos;s trade fills. A copy is your own trade that references it. The caller&apos;s cut of the copy fee is credited by the ledger, and everything is priced at the live Chainlink index.</p>
      <h2>How it runs</h2>
      <ul>
        <li><b>Custodial.</b> You deposit USDG on Robinhood Chain to Barrow&apos;s company wallet. Barrow holds it and credits your balance.</li>
        <li><b>Off-chain book.</b> Balances, positions, calls, copies, fades and fees live on Barrow&apos;s ledger. Trades settle there at the index price, instantly and without gas.</li>
        <li><b>Paid out on chain.</b> Small withdrawals are paid automatically from Barrow's payout wallet, within fixed per-withdrawal and daily limits; larger ones are reviewed and paid from the company wallet. Either way the transaction hash is on your account desk.</li>
        <li><b>Checkable.</b> Proof of reserves shows the company wallet&apos;s live USDG balance next to what Barrow owes its users.</li>
      </ul>
      <h2>What we won&apos;t build</h2>
      <ul><li>Auto-copy that trades without you or a key you made.</li><li>Follow-forever mirror vaults: every copy is one call, one window.</li><li>DMs. Rooms only.</li><li>Promises about returns.</li></ul>
    </>,
  },
  {
    slug: "trust", title: "Trust model", blurb: "Who holds what, what can go wrong, and what Barrow does about it.",
    body: <>
      <p>Barrow is custodial. When you deposit, your USDG sits in Barrow&apos;s company wallet and your balance is an entry on Barrow&apos;s books. You are trusting Barrow to keep that wallet safe, keep the ledger right and pay withdrawals. This page says exactly where that trust sits.</p>
      <div className="tbl-wrap tbl-gap" tabIndex={0}>
        <table className="tbl">
          <thead><tr><th>Thing</th><th>Who controls it</th><th>What can go wrong</th><th>What Barrow does</th></tr></thead>
          <tbody>{trustRows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} className={i === 0 ? "td-k" : undefined}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <h2>Company wallet</h2>
      <p className="mono wrapany">{wallet}</p>
      <p>This is the only address Barrow takes deposits on and pays withdrawals from. Anyone can read its USDG balance on the explorer.</p>
    </>,
  },
  {
    slug: "spot", title: "Spot", blurb: "Synthetic spot: exposure at the index, settled in USDG.",
    body: <>
      <p>Spot on Barrow is synthetic. When you buy, Barrow records a 1× long with no liquidation on its books at the live Chainlink index price. It settles in USDG. You don&apos;t own the token, and nothing is swapped on chain.</p>
      <h2>What that means</h2>
      <ul>
        <li>Your gain or loss follows the index from your entry. Sell any time the market is open or close-only.</li>
        <li>Fee: {params.openFeeBpsCrypto.value} bps on crypto, {params.openFeeBpsEquity.value} bps on stocks and ETFs.</li>
        <li>Stock and ETF feeds follow market hours. Outside them the market is close-only.</li>
        <li>You get no votes, dividends or token transfers. To hold a token yourself, buy it elsewhere.</li>
      </ul>
    </>,
  },
  {
    slug: "perps", title: "Perps", blurb: "Index-priced, isolated margin, profit caps, the house on the other side.",
    body: <>
      <p>Perps are linear, USD-quoted and settled in USDG on Barrow&apos;s books. The house is the counterparty. Your entry and exit fills move slightly with the market&apos;s skew, pegged to the index, so a round trip at an unchanged index costs only fees. Unrealized PnL, equity and liquidation are measured at the Chainlink index.</p>
      <h2>Prices</h2>
      <ul>
        <li>Orders that would push skew past 2% of virtual depth, or the price past {params.maxPremiumBps.value} bps from index, are refused.</li>
        <li>Funding accrues every 15 seconds from the premium (premium ÷ 8 per hour, capped at ±10 bps an hour), so the crowded side pays. It settles when you close.</li>
      </ul>
      <h2>Leverage</h2>
      <ul>
        <li>Crypto: up to {lev.CRYPTO.base}×, maintenance margin {lev.CRYPTO.mmr * 100}% of notional.</li>
        <li>Stocks and ETFs: up to {lev.EQUITY.base}×, maintenance margin {lev.EQUITY.mmr * 100}%. These are synthetic. You do not own the stock, get no votes and no dividends.</li>
      </ul>
      <h2>Solvency</h2>
      <p>Every position reserves a maximum payout of {params.profitCapMultiple.value}× its margin from the house at open, so you can get up to {params.profitCapMultiple.value + 1}× your margin back. Opening is refused if reserved profit would not fit in 80% of the house&apos;s free reserves. Liquidations close at the index with a 50 bps fee to the house.</p>
    </>,
  },
  {
    slug: "risk", title: "Risk disclosure", blurb: "Read this before you deposit, trade or copy.",
    body: <>
      <p>Trading with leverage can lose your whole margin quickly. Copying a call carries exactly the same risk as placing the trade yourself. Nothing on Barrow is advice.</p>
      <h2>Specific risks</h2>
      <ul>
        <li><b>Custody.</b> Barrow holds your deposits in its company wallet. If that wallet is compromised, or Barrow fails, you can lose what you deposited. Only deposit what you can afford to lose.</li>
        <li><b>Counterparty.</b> The house takes the other side of your trades. Your winnings are paid from its reserves, which are capped and can run low; then new trades are refused.</li>
        <li><b>Withdrawal delay.</b> Withdrawals above the automatic limit, from accounts whose first deposit is under a day old, or beyond the daily automatic limit are reviewed by a person before they are paid. That takes time and a withdrawal can be rejected, with funds returned to your balance.</li>
        <li><b>Software risk.</b> A bug in the ledger or trading engine can lose funds.</li>
        <li><b>Oracle latency.</b> Feeds update on a heartbeat or a deviation threshold. A position closed within {params.minHoldSec.value} seconds of opening keeps losses but not gains, to blunt front-running.</li>
        <li><b>Stock gaps.</b> Stock and ETF feeds follow market hours. Weekends and holidays are close-only, and prices can gap at the open.</li>
        <li><b>Issuer risk.</b> USDG can be frozen by its issuer, including in Barrow&apos;s company wallet.</li>
        <li><b>Caller incentives.</b> Callers and streamers earn when you copy. A caller who exits within 10 minutes forfeits their payout and the card says so, but incentives still differ from yours.</li>
      </ul>
    </>,
  },
  {
    slug: "copy", title: "Copy & Fade", blurb: "The three-minute window and the anti-gaming rules.",
    body: <>
      <p>When a Gang member trades and posts it, the call opens a {params.copyWindowSec.value / 60}:00 window, enforced by the server. Tap <b>Copy</b> to take the same side or <b>Fade</b> to take the other side, at your own size, from ${params.minCopyUsd.value} notional.</p>
      <h2>You fill at the price now</h2>
      <p>Never at the caller&apos;s price. The card shows the caller&apos;s fill next to yours so you see the gap before you confirm.</p>
      <h2>Rules the server enforces</h2>
      <ul>
        <li>No self-copy.</li>
        <li>The window can&apos;t be extended and calls can&apos;t be edited. At most {params.maxCallsPerHour.value} calls per caller per hour.</li>
        <li>A caller who exits within {params.callerMinHoldSec.value / 60} minutes forfeits all payouts for that call.</li>
        <li>Caller payouts are held for 24 hours, so flagged sybil copies can be voided. Voiding never touches copiers&apos; funds.</li>
      </ul>
      <p>Copy and fade fee: {params.copyFeeBps.value} bps of notional, on top of the open fee. The caller&apos;s 45% is held in escrow for 24 hours, then released to their balance (or kept by the house if they exited early). The Gang owner gets 10%, the house the rest.</p>
    </>,
  },
  {
    slug: "leaderboard", title: "Leaderboard", blurb: "How callers are ranked, from the ledger only.",
    body: <>
      <p>Every stat comes from fills and closes on Barrow&apos;s ledger, priced at the Chainlink index. No self-reported PnL. No screenshots. No paid placement.</p>
      <h2>Measures</h2>
      <ul>
        <li><b>Copied volume</b> over 7 or 30 days.</li>
        <li><b>Copier outcome:</b> median PnL of copiers at close, at index.</li>
        <li><b>Hit rate:</b> share of calls where the index moved the called way one hour later.</li>
      </ul>
      <p>Activity flagged as sybil is excluded. The exact formula is served by the API and shown on the board.</p>
    </>,
  },
  {
    slug: "agents", title: "Agents", blurb: "API keys that trade but never withdraw.",
    body: <>
      <p>An agent key is a secret you create on /agents. It can place, close, copy and fade inside limits you set: markets, max order size, max leverage, max daily loss and expiry (30 days at most). It can read your account and positions. It can never request withdrawals, create keys or post in chat.</p>
      <h2>Connecting</h2>
      <ul>
        <li>Add Barrow&apos;s MCP endpoint to an MCP client with the header <code>Authorization: Bearer &lt;key&gt;</code>.</li>
        <li>Barrow stores only a hash of the key. It is shown once when you create it.</li>
      </ul>
      <p>Revoke one key from /agents. The next request with it fails.</p>
    </>,
  },
  {
    slug: "terms", title: "Terms of use (draft)", blurb: "Draft for counsel. Not yet reviewed.",
    body: <>
      <p><b>This is a draft written for legal review. It has not been reviewed.</b></p>
      <ul>
        <li>Barrow is a custodial service. USDG you deposit is held in Barrow&apos;s company wallet and recorded as a balance on Barrow&apos;s books.</li>
        <li>Trades settle on Barrow&apos;s books at live Chainlink index prices. Barrow&apos;s house is the counterparty to every trade.</li>
        <li>Withdrawals are paid to the address you signed in with, automatically within limits or after review. Barrow may delay or reject a withdrawal, returning the funds to your balance.</li>
        <li>You are responsible for your wallet, your keys, your API keys and your trades, including copies. Barrow does not give advice.</li>
        <li>Perps, copy trading and live streams may be restricted where you live. Don&apos;t use them where they aren&apos;t allowed.</li>
        <li>The software is provided as is, without warranties.</li>
        <li>Barrow is an independent project, not affiliated with Robinhood or any issuer.</li>
      </ul>
    </>,
  },
  {
    slug: "privacy", title: "Privacy (draft)", blurb: "What is stored, for how long, and how to delete it.",
    body: <>
      <p><b>Draft for legal review.</b></p>
      <ul>
        <li><b>Wallet address and handle:</b> stored to run your account and show your messages.</li>
        <li><b>Ledger:</b> deposits, withdrawals, positions, fills, fees and calls tied to your address. Kept as financial records.</li>
        <li><b>Chat messages:</b> stored per Gang. Deletable from Settings once signed in.</li>
        <li><b>API keys:</b> only a hash is stored, with the limits you set.</li>
        <li><b>Voice:</b> audio is not stored. Transcripts are kept 7 days for your own history.</li>
        <li><b>On-chain data</b> (your deposit and withdrawal transfers) is public by nature and can&apos;t be deleted by anyone.</li>
        <li>Sound, motion and sidebar preferences stay in your browser.</li>
      </ul>
    </>,
  },
];

export const docBySlug = (s: string) => docs.find((d) => d.slug === s);
