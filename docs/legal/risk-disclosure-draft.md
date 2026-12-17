# Squawk — Risk Disclosure

> **DRAFT FOR COUNSEL — NOT REVIEWED, NOT IN FORCE.** Prepared by the build team from the spec (§23) and the on-chain
> verification log. Counsel must review before any user sees it.

Trading on Squawk can lose you some or all of the money you put in. Read this before you deposit.

## Smart-contract risk
- Squawk's contracts are **unaudited**. Bugs can cause loss of funds. Caps are kept small until an audit is published.
- Squawk depends on contracts it does not control: the Uniswap v4 PoolManager on Robinhood Chain (its bytecode was
  checked against the published source on 2026-12-17), token contracts and price feeds.

## Market risk
- Prices move fast. A copy executes at the price when you confirm, not the caller's price.
- Liquidity in some pools is thin; large trades move the price. The router rejects swaps that land too far from the
  reference feed, which means some trades will fail rather than fill badly.
- **Copying carries the same risk as trading.** A caller can sell right after you copy.

## Perpetuals (stage 2 — off until legal sign-off)
- Leverage multiplies losses. Positions can be liquidated and you can lose the whole margin.
- Stock and ETF perps are **synthetic**: no shares, no votes, no dividends.
- Price feeds for stocks update on a market schedule. On 2026-12-17 the observed gaps were up to ~2 days over a weekend
  and up to ~18 hours overnight on weekdays. Markets go close-only or halt when the feed is stale or the issuer pauses
  it (for example around a corporate action); you may be unable to open or close at the moment you want.
- Profits are capped at 9× margin per position and are reduced if you close very soon after opening.

## Oracle and network risk
- Prices come from third-party feeds. Feeds can be late, wrong or paused. Squawk refuses stale or invalid prices, which
  can block trading.
- Robinhood Chain is a layer-2 network run by a single sequencer. If it stops, nothing can trade; after it restarts
  Squawk waits a grace period before allowing new risk or liquidations.

## Issuer and token risk
- **USDG** is issued by Paxos and can be frozen or paused by its issuer. A freeze affecting Squawk contracts would halt
  them.
- **cbBTC** is issued by Coinbase; its contract on Robinhood Chain has pause and freeze functions (verified on-chain
  2026-12-17). Its official listing for this chain was not confirmed at build time.
- Stock tokens are issued by a third party; their price feeds can be paused by the issuer.
- Look-alike tokens exist. Squawk only trades tokens on its allow-list and blocks known impostors, but check addresses
  yourself.

## Agent and AI risk
- An agent session key can trade within your limits until you revoke it or it expires; it can lose money inside those
  limits. It cannot withdraw.
- AI and voice features can be wrong or mis-hear you. Every order shows a ticket to review.

## Regulatory risk
- Rules for perps, copy trading and live finance streams differ by country and may change. Features may be unavailable
  where you live.

Squawk is not advice and is not affiliated with Robinhood, Coinbase, Paxos, Chainlink or Uniswap.
