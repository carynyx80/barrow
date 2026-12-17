import type { ReactNode } from "react";
import { params } from "@squawk/config";

export interface Doc { slug: string; title: string; blurb: string; body: ReactNode }

const lev = params.leverage;

const trustRows: [string, string, string, string][] = [
  ["Your Squawk account funds", "You (owner wallet)", "You lose your wallet key", "Nothing Squawk can do. We can't recover or move funds."],
  ["Session keys", "You grant and revoke; scope is on-chain", "A key leaks", "Scope caps losses. No withdraw. Instant revoke. Expiry."],
  ["Hosted MCP key", "Squawk's key service holds a trade-only key you created", "Squawk server compromise", "Same on-chain caps as any session key. Revoke from /agents."],
  ["Perp prices", "Chainlink feeds plus Squawk guards", "Stale or paused feed, sequencer down", "Market goes close-only. No new risk."],
  ["LP vault", "Pooled by LPs", "Traders win more than fees", "Profit caps reserved at open. Insurance tranche. Open-interest caps."],
  ["cbBTC", "Coinbase (custodial issuer)", "Issuer or bridge event, depeg", "Depeg guard against BTC/USD, haircut, collateral cap."],
  ["USDG", "Paxos (issuer, can freeze)", "Freeze or depeg", "Depeg guard, USDG/USD feed, per-account caps."],
  ["Gang chat, streams", "Squawk servers", "Moderation, outages", "Chat is not a source of truth: trade cards come from chain events."],
  ["AI panel", "Third-party models", "Wrong or biased output", "Labeled Not advice. Never places orders on its own."],
  ["Params", "SquawkGovernor (multisig + timelock)", "A bad change", "Hard on-chain bounds. 48 h timelock. Guardian can only pause."],
];

export const docs: Doc[] = [
  {
    slug: "why", title: "Why Squawk", blurb: "Why the call, the trade and the receipt belong on one chain.",
    body: <>
      <p>Trading is already social. People trade off calls in group chats and on streams. But the call, the trade and the payout live in different apps, the proof is a screenshot, and copying someone means trusting a stranger, sometimes with your keys.</p>
      <p>Squawk puts all three on the same chain. A call is an on-chain event emitted in the same transaction as the caller&apos;s trade. A copy is your own signed trade that references it. The caller&apos;s cut is paid by the contract. Agents get keys that can trade but can&apos;t take.</p>
      <h2>What ships when</h2>
      <ul>
        <li><b>Stage 1, spot floor and Gangs.</b> Your account, swaps through existing pools, Gangs with chat and spot calls, Proof, Portfolio, the mic and the consensus panel.</li>
        <li><b>Stage 2, perps and live.</b> Index-priced perps on BTC and ETH first, the LP vault, live streams with call overlays, the leaderboard.</li>
        <li><b>Stage 3, agents.</b> Scoped session keys and an MCP endpoint so any agent can trade inside limits you set.</li>
      </ul>
      <p>Right now the Squawk contracts are not deployed. Pages for later stages are visible as previews and say so. Nothing can execute.</p>
      <h2>What we won&apos;t build</h2>
      <ul><li>Custody of your funds.</li><li>Auto-copy that trades without your signature or your session key.</li><li>Follow-forever mirror vaults: every copy is one call, one window.</li><li>DMs. Rooms only.</li><li>Upgradeable proxies on the money contracts.</li></ul>
    </>,
  },
  {
    slug: "trust", title: "Trust model", blurb: "Who controls what, what can go wrong, and what Squawk does about it.",
    body: <>
      <p>Self-custody is the line Squawk never crosses. No Squawk contract, server, agent or session key can move your funds anywhere except back to you.</p>
      <div className="tbl-wrap" tabIndex={0} style={{ marginTop: 20 }}>
        <table className="tbl">
          <thead><tr><th>Thing</th><th>Who controls it</th><th>What can go wrong</th><th>What Squawk does</th></tr></thead>
          <tbody>{trustRows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} style={i === 0 ? { color: "var(--text)" } : undefined}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </>,
  },
  {
    slug: "spot", title: "Spot", blurb: "How swaps route, what they cost, where the output goes.",
    body: <>
      <p>Squawk does not run its own spot exchange. Your swap goes into existing Uniswap v4 pools on Robinhood Chain, and into pools Squawk seeds. Prices are pool prices, not index prices. Squawk adds a fee and a receipt, the call, and nothing else.</p>
      <h2>The router</h2>
      <ul>
        <li>Squawk&apos;s router talks to the pool manager directly. It has no dependency on any third-party router.</li>
        <li>Output always lands in your own account. The recipient is hard-coded.</li>
        <li>Only allow-listed pools and tokens. Deny-listed look-alikes are rejected everywhere.</li>
        <li>When both legs have a verified feed, the swap reverts if the price is more than 150 bps from the index ratio (300 bps for stock tokens).</li>
      </ul>
      <h2>Fees</h2>
      <ul>
        <li>External pools: {params.routerFeeBps.value} bps taken by the router.</li>
        <li>Squawk-seeded pools: {params.hookFeeBps.value} bps taken in-pool by the Squawk hook. A hook only lives on pools created with it, so external pools can&apos;t carry it.</li>
      </ul>
    </>,
  },
  {
    slug: "perps", title: "Perps", blurb: "Index-anchored vAMM, isolated margin, profit caps.",
    body: <>
      <p>Perps are linear, USD-quoted and settled in USDG. A virtual AMM sets your fill from the market&apos;s skew. It is re-pegged to the index on every trade, and the LP vault is the counterparty.</p>
      <h2>Prices</h2>
      <ul>
        <li>Entry price is your vAMM fill. PnL, equity and liquidation use the index, never the mark. Moving the vAMM can&apos;t liquidate anyone.</li>
        <li>Trades that would push skew past 2% of virtual depth, or the mark past {params.maxPremiumBps.value} bps from index, are rejected.</li>
      </ul>
      <h2>Leverage</h2>
      <ul>
        <li>Crypto: up to {lev.CRYPTO.base}×, maintenance margin {lev.CRYPTO.mmr * 100}% of notional.</li>
        <li>Stocks and ETFs: up to {lev.EQUITY.base}×, maintenance margin {lev.EQUITY.mmr * 100}%. These are synthetic. You do not own the stock, get no votes and no dividends.</li>
      </ul>
      <h2>Solvency</h2>
      <p>Every position reserves a maximum payout of {params.profitCapMultiple.value}× its margin from the vault at open, so you can get up to {params.profitCapMultiple.value + 1}× your margin back. Opening is rejected if reserved payouts would pass {params.maxUtilisation.value * 100}% of vault assets.</p>
    </>,
  },
  {
    slug: "risk", title: "Risk disclosure", blurb: "Read this before you trade, copy or provide liquidity.",
    body: <>
      <p>Trading with leverage can lose your whole margin quickly. Copying a call carries exactly the same risk as placing the trade yourself. Nothing on Squawk is advice.</p>
      <h2>Specific risks</h2>
      <ul>
        <li><b>Unaudited code.</b> The contracts have not been audited. Bugs can lose funds.</li>
        <li><b>Oracle latency.</b> Feeds update on a heartbeat or a deviation threshold. A position closed within {params.minHoldSec.value} seconds of opening keeps losses but not gains, to blunt front-running. Some residual risk remains.</li>
        <li><b>Stock gaps.</b> Stock and ETF feeds follow market hours. Weekends and holidays are close-only, and prices can gap at the open.</li>
        <li><b>Issuer risk.</b> USDG can be frozen by its issuer. cbBTC depends on a custodial issuer. Stock tokens can pause for corporate actions.</li>
        <li><b>Caller incentives.</b> Callers and streamers earn when you copy. A caller who exits within 10 minutes forfeits their payout and the card says so, but incentives still differ from yours.</li>
        <li><b>Vault risk.</b> LPs take the other side of traders and can lose money when traders win.</li>
      </ul>
    </>,
  },
  {
    slug: "copy", title: "Copy & Fade", blurb: "The three-minute window and the anti-gaming rules.",
    body: <>
      <p>When a Gang member trades and posts it, the call opens a {params.copyWindowSec.value / 60}:00 window, enforced on-chain. Tap <b>Copy</b> to take the same side or <b>Fade</b> to take the other side, at your own size, from ${params.minCopyUsd.value}.</p>
      <h2>You fill at the price now</h2>
      <p>Never at the caller&apos;s price. The card shows the caller&apos;s fill next to yours so you see the gap before you sign.</p>
      <h2>Rules the contracts enforce</h2>
      <ul>
        <li>No self-copy: copies from an account with the same owner revert.</li>
        <li>The window can&apos;t be extended and calls can&apos;t be edited. At most {params.maxCallsPerHour.value} calls per caller per hour.</li>
        <li>A caller who exits within {params.callerMinHoldSec.value / 60} minutes forfeits all payouts for that call.</li>
        <li>Caller payouts sit in escrow for 24 hours, so flagged sybil copies can be voided. Voiding never touches user funds.</li>
        <li>Calls can only reference allow-listed markets and pools.</li>
      </ul>
      <p>Copy and fade fee: {params.copyFeeBps.value} bps of notional.</p>
    </>,
  },
  {
    slug: "leaderboard", title: "Leaderboard", blurb: "How callers are ranked, from chain data only.",
    body: <>
      <p>Every stat comes from on-chain fills and closes at index prices, computed by Squawk&apos;s indexer. No self-reported PnL. No screenshots. No paid placement.</p>
      <h2>Measures</h2>
      <ul>
        <li><b>Copied volume</b> over 7 or 30 days.</li>
        <li><b>Copier outcome:</b> median PnL of copiers at close, at index.</li>
        <li><b>Hit rate:</b> share of calls where the index moved the called way one hour later.</li>
      </ul>
      <p>Activity flagged as sybil (copiers funded by the caller&apos;s owner within 7 days) is excluded. The exact formula is served by the API and shown on the board.</p>
    </>,
  },
  {
    slug: "agents", title: "Agents", blurb: "Session keys that trade but never withdraw.",
    body: <>
      <p>A session key is a separate key your account lets trade inside limits you set: markets, max order size, max leverage, max daily loss, max slippage and expiry. It has zero withdrawal rights. The account&apos;s withdraw functions only answer to the owner, and the session manager is never the owner.</p>
      <h2>Hosted or local</h2>
      <ul>
        <li><b>Hosted:</b> Squawk&apos;s key service holds a trade-only key you created and granted on-chain. Squawk can sign only trades inside that scope.</li>
        <li><b>Local:</b> run the agent server on your machine. Squawk never sees the key.</li>
      </ul>
      <p>Revoke one key or all keys from /agents. It takes effect in the next block.</p>
    </>,
  },
  {
    slug: "terms", title: "Terms of use (draft)", blurb: "Draft for counsel. Not yet reviewed.",
    body: <>
      <p><b>This is a draft written for legal review. It has not been reviewed.</b></p>
      <ul>
        <li>Squawk is software. It does not hold your funds, execute on your behalf without your signature or session key, or give advice.</li>
        <li>You are responsible for your wallet, your keys and your trades, including copies.</li>
        <li>Perps, copy trading and live streams may be restricted where you live. Don&apos;t use them where they aren&apos;t allowed.</li>
        <li>The software is provided as is, unaudited, without warranties.</li>
        <li>Squawk is an independent project, not affiliated with Robinhood or any issuer.</li>
      </ul>
    </>,
  },
  {
    slug: "privacy", title: "Privacy (draft)", blurb: "What is stored, for how long, and how to delete it.",
    body: <>
      <p><b>Draft for legal review.</b></p>
      <ul>
        <li><b>Wallet address and handle:</b> stored to run your session and show your messages.</li>
        <li><b>Chat messages:</b> stored per Gang. Deletable from Settings once signed in.</li>
        <li><b>Voice:</b> audio is not stored. Transcripts are kept 7 days for your own history.</li>
        <li><b>On-chain data</b> is public by nature and can&apos;t be deleted by anyone.</li>
        <li>Sound, motion and sidebar preferences stay in your browser.</li>
      </ul>
    </>,
  },
];

export const docBySlug = (s: string) => docs.find((d) => d.slug === s);
