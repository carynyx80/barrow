# Squawk — Terms of Use

> **DRAFT FOR COUNSEL — NOT REVIEWED, NOT IN FORCE.** Written by the build team as a starting point for the owner's
> lawyers (spec §23, V23). It has not been reviewed by anyone qualified. Bracketed items are open questions for counsel.
> Do not publish or link this text as Squawk's terms until counsel has rewritten and approved it.

## 1. Who we are and what Squawk is
Squawk is software: a website, an API and a set of smart contracts on Robinhood Chain (chain id 4663). It lets you
create a smart-contract account that you control, trade through decentralised liquidity pools, post your trades as
"calls" in group rooms ("Gangs"), and copy or fade other people's calls. [Entity name, registered address and governing
law — counsel.]

Squawk is an independent project. It is **not affiliated with, endorsed by or sponsored by** Robinhood, Coinbase, Paxos,
Chainlink, Uniswap or any token issuer.

## 2. Eligibility
You must be at least 18 [or the age of majority where you live]. You may not use Squawk if you are in, or a resident
of, a sanctioned country or a jurisdiction where the features you use are prohibited. [Geofence list
(`GEOBLOCK_COUNTRIES`) to be set by counsel; default draft blocks perps for the United States and sanctioned
jurisdictions. Questions for counsel: Nigeria (SEC Nigeria / ISA 2025), EU (MiCA), UK (FCA financial promotions).]

## 3. Self-custody
Your Squawk account is a smart contract owned by your wallet. Squawk does not hold your funds and cannot withdraw them.
You are responsible for your wallet, keys and devices. If you lose your wallet key, nobody — including Squawk — can
recover your account.

Agent session keys (if you create one) can place trades within limits you set and cannot withdraw. If you use a hosted
agent key, Squawk holds a delegated, trade-only key on your behalf in a key-management service. [Counsel: disclosure
wording for the hosted key; whether this changes custody analysis.]

## 4. No advice
Nothing on Squawk is investment, legal or tax advice, or a recommendation. Calls, Gangs, leaderboards, streams and the
AI panel show what people and software say and do; they are not advice. You decide every trade.

## 5. Copying and fading
Copying or fading a call is a separate trade that you make, at the price at the time you make it, which may differ from
the caller's price. **Copying carries the same risk as trading.** Callers may exit at any time, including right after
you copy. [Counsel: whether caller payouts tied to copy volume are inducements / advice / portfolio management.]

## 6. Synthetic exposure (perpetuals — stage 2, off until sign-off)
Stock and ETF perpetuals on Squawk are **synthetic**: you do not own the stock, you have no voting or dividend rights,
and the price follows a third-party price feed for a tokenised version of the stock. Markets can close, go close-only or
halt when the feed is stale, paused or unavailable. [Counsel: regulatory status of perps on US equities in each
target jurisdiction.]

## 7. Risks
See the Risk Disclosure ([risk-disclosure-draft.md](risk-disclosure-draft.md)). The contracts are **unaudited** until an
audit report link is published in the app.

## 8. Fees
Fees are set in the smart contracts, shown before you confirm a transaction, and can change only within on-chain
bounds after a 48-hour timelock. Network fees are paid to the network, not to Squawk.

## 9. Conduct
No market manipulation, wash trading, Sybil copy-farming, impersonation, scams, phishing links or harassment. Squawk may
remove content, hide calls from public lists, or void pending caller payouts flagged as abusive (the on-chain guardian
can void a payout during its 24-hour hold; it cannot move your funds).

## 10. Streams (stage 2, off until sign-off)
Streamers are paid when viewers copy their calls; that relationship is disclosed on every stream. [Counsel:
finfluencer / financial-promotion rules per jurisdiction; moderation and takedown policy.]

## 11. Availability and changes
Squawk is provided "as is". The website and API can be down; the contracts keep working without them. We may change
these terms with notice in the app. [Counsel: limitation of liability, indemnity, dispute resolution, governing law.]

## 12. Contact
[Support channel — public only; Squawk never DMs users first.]
