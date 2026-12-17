# Launch drafts — NOT POSTED

> Drafts for the owner. Nothing here has been posted, scheduled or sent anywhere (spec §0.9). Each draft says what must be
> true before it can go out. Banned-words list (§0.6) checked: none of the banned phrases appear below.
> Replace `{LINK}` with the production URL. Do not add numbers (users, volume, PnL) unless they come from the indexer or
> on-chain reads at posting time.

---

## A. Preview post (usable today — the contracts are not deployed)
**Precondition:** none beyond the app being reachable.

> Building Squawk: a trading floor where every trade is a call.
>
> Join a Gang. When someone trades, it shows up as a live call. You get three minutes to copy it or fade it — your
> wallet, your account, your choice.
>
> The floor is open for reading: live index prices from Robinhood Chain, Gang rooms, chat. Trading turns on after the
> contracts are audited and deployed. Until then every trade button tells you so.
>
> Unaudited. Not advice. Not affiliated with Robinhood.
> {LINK}

## B. Thread — how it works (post only after Stage 1 mainnet deploy + `/proof` shows the addresses)
1. Squawk is live on Robinhood Chain. Hear the call, make the trade. (thread)
2. Every Squawk account is a contract you own. It can swap, post a call, copy or fade. Only you can move funds
   out of it — not Squawk, not an agent key. There is no "execute anything" function in it.
3. A call is a real trade, posted on-chain with its fill price. Copies land at the price *now*, and you see the gap
   before you confirm.
4. Copy window: three minutes. After that the contract refuses the copy. You can't copy yourself, even from a second
   account with the same owner.
5. Every contract address and code hash is on {LINK}/proof, read live from the chain.
6. Still unaudited — caps are small on purpose. Copying carries the same risk as trading. Not advice.

## C. Short post — Gang launch
> Start a Gang, trade in the open, let your room copy or fade you inside three minutes. Callers earn a share of copy
> fees only after a 24-hour hold, and only if they didn't bail early. {LINK}
> Unaudited · Not advice · Copying carries the same risk as trading.

**Precondition:** copy fees enabled — requires `docs/legal-signoff.md` (§0.10). Until then, drop the second sentence.

## D. Builder / agent post (Stage 3 only)
> Give an agent a Squawk session key: it can trade inside the limits you set — size, leverage, markets, daily loss,
> expiry — and nothing else. No withdrawals, ever. Revoke it and it stops next block. {LINK}/agents
> Unaudited · Not advice.

**Precondition:** Stage 3 DoD (session-key e2e, revoke-next-block evidence, hosted key in KMS).

## E. Footer lines (reuse everywhere)
- Squawk is an independent project and is not affiliated with Robinhood, Coinbase, Paxos, Chainlink or Uniswap.
- Unaudited. Not advice. Copying carries the same risk as trading.
- Squawk will never DM you. Support happens in public channels only.
