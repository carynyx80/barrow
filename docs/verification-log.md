# Verification log (spec §2.5, V1 to V14)

Date of every run below: **2026-12-17** (sandbox clock, UTC). Chain: Robinhood Chain mainnet, chain id 4663.
Primary RPC `https://rpc.mainnet.chain.robinhood.com` (public; **prunes state older than ≈ 6 to 8k blocks ≈ 10 to 15 min**,
so pinned-block reads and fork tests use the archive endpoint `https://robinhood.drpc.org`, which V1 shows serving the
same chain). Machine-readable results: [`docs/verification.json`](verification.json) (written by the scripts; every
value below comes from it). Scripts live in `scripts/verify/` and are read-only (no keys, no transactions).

Rule used throughout: if a check could not run, it says **not verified** and why. Nothing here was guessed.

| # | Status | Script |
|---|---|---|
| V1 | **verified** (chain id, Cancun opcodes, ArbOS, CREATE2 proxy, 2nd RPC). Testnet **not verified** | `v1-chain.mjs` |
| V2 | **partially verified** (on-chain facts). Coinbase listing **not verified** | `v2-v5-tokens.mjs` |
| V3 | **partially verified** (on-chain facts). Paxos docs / OFT **not verified** | `v2-v5-tokens.mjs` |
| V4/V5 | supply re-read; issuer docs **not verified**; entries stay disabled | `v2-v5-tokens.mjs` |
| V6 | PoolManager + StateView **byte-identical** to canonical source; V4Quoter / PositionManager **not matched** | `v6-v4-contracts.mjs`, `v6-bytecode-diff.mjs` |
| V8 | **verified** inventory (3,734 pools between feed-priced assets; 523 with in-range liquidity) | `v8-pools.mjs` |
| V9 | **verified on fork**: hook mined (flags 0x20C4) via CREATE2 proxy, pool initialised and swapped | `contracts/test/fork/Fork4663.t.sol` |
| V10 | **sampled** 7-day round history per feed (heartbeat = max observed gap, a lower bound) | `v10-feeds.mjs` |
| V11 | **none found** (directory unreachable, see V14) | `v10-feeds.mjs` |
| V12 | **verified** fingerprint (codehash + beacon impl) for all 10 tokens; creator **not verified** | `v12-stocks.mjs` |
| V13 | **none found**; GLD stays gated | `v10-feeds.mjs` |
| V14 | **not verified**: directory host blocked by the sandbox network (deploy stays blocked on V14) | `v14-directory.mjs` |

---

## V1: chain parameters

```
node scripts/verify/v1-chain.mjs          # block 140,224,033 (ts 1797501700)
```

| Fact | Result |
|---|---|
| `eth_chainId` | `0x1237` = **4663** |
| Block cadence | 200 blocks in 21 s → **≈ 0.105 s/block** (use `block.timestamp`, never block counts) |
| Header | Arbitrum fields present: `l1BlockNumber` 0x196a2ef, `sendCount`, `mixHash` packs ArbOS data |
| ArbOS | `ArbSys(0x64).arbOSVersion()` = 116 → **ArbOS 61**; `arbBlockNumber()` = head |
| Gas model | `ArbGasInfo(0x6c).getPricesInWei()` → perL2Tx 0, perL1CalldataByte 0, perArbGas 20,042,000 wei (0.02 gwei); L1 data component priced at 0 at read |
| `PUSH0` | supported (init code `5f5ff3` executed) |
| `TSTORE`/`TLOAD` | **supported**: init code stored 0x2a in transient slot 1 and returned it |
| `MCOPY` | supported |
| `BLOBBASEFEE` | **not supported** ("BLOBBASEFEE is not supported on Arbitrum"), irrelevant to Barrow; `evm_version = cancun` compiles fine because no contract uses it |
| `eth_estimateGas` of a TSTORE creation tx | 60,678 |
| CREATE2 proxy `0x4e59…956C` | 69 bytes, codehash `0x2fa86add…7e4989` (pinned in `Deploy.s.sol`) |
| Multicall3 | 3,808 bytes |
| Second RPC | `https://robinhood.drpc.org` → chain id 4663, head within a few hundred blocks of primary; **archive** (served state 30M blocks back) |
| Testnet 46630 | **not verified**: testnet RPC host is not on this sandbox's network allowlist; not probed |

## V2: cbBTC `0xCEC185eB182c47d1bA1EFc84e6959e18cd620Be4`

```
node scripts/verify/v2-v5-tokens.mjs      # block 140,224,616
```
- name "Coinbase Wrapped BTC", symbol cbBTC, **decimals 8**, totalSupply 5,113,811,892 raw (≈ 51.14 cbBTC).
- Proxy runtime 1,182 bytes, codehash `0xce09c534…8c320` (asserted in the fork test).
- EIP-1967 implementation `0x3b54B8c2BCbb673a42C98Db9F6Ec95128d46c71E` (13,777 bytes, codehash `0xdc2c1f92…de56`).
- EIP-1967 admin `0xae00ea4E74090fCC07abFfe2f5a5F84e77f44245` (1,437-byte contract) whose `owner()` = `0xf09AFe78d3c7d359b334d7cB88995751F7eC5E13` (same as the token's `owner()`).
- Privileged selectors present in the implementation: `pause()`, `unpause()`, **`freeze(address)`, `unfreeze(address)`, `isFrozen(address)`**, `mint`, `burn`, `grantRole`. `paused()` = false at read.
- **Not verified:** that this is Coinbase's official 4663 deployment (issuer docs not reachable from the sandbox; `robinhoodchain.blockscout.com` API returned a Cloudflare challenge). The gateway-derived look-alike `0xd3FC…66d1` has supply 1 raw unit and is deny-listed.

## V3: USDG `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168`

- "Global Dollar" / USDG, **decimals 6** (re-read), totalSupply 659,163,256.178614 USDG.
- 170-byte proxy, codehash `0x864cc9ad…36a6`. EIP-1967 implementation `0x68184C449E1a8f34fA18d289737129FD27B66f8F` (18,644 bytes, codehash `0x3a551ac5…3baf`). No EIP-1967 admin slot → UUPS-style (`upgradeTo`/`upgradeToAndCall` in the implementation).
- `owner()` = `0xcFA0388f5ddf905FdC08c45c716C15Dc10A14C6F`; `paused()` = false.
- Selector scan found `mint`, `increaseSupply`, `decreaseSupply`, `burn`, `upgradeTo*`, `grantRole`. No `freeze`/`blacklist` selector under the common names. **This does not prove there is no freeze power** (the scan only checks known signatures; Paxos tokens historically freeze via asset-protection roles). Threat model T8 keeps "USDG can freeze" as the assumption.
- **Not verified:** Paxos documentation, LayerZero OFT behaviour (no OFT `send`/`setPeer` selector seen).

## V4 / V5: bridged USDC / USDT

- USDC `0x80e0…6cA8`: 6 dp, supply 385.396319; beacon proxy of the Arbitrum standard gateway token (`l2Gateway()` = `0xfd9b…b31e`, `l1Address()` = L1 USDC `0xA0b8…eB48`).
- USDT `0xe246…4380`: 6 dp, supply 2,599.241238; same beacon / gateway; `l1Address()` = L1 USDT.
- WBTC canonical `0x6bac…F6e6`: 8 dp, supply 0.00566944; same gateway pattern. WETH: 18 dp, supply 34,332.87, custom gateway `0x1D18…F055`.
- **Not verified:** Circle-native USDC or USD₮0 on 4663. All three entries stay **disabled**.

## V6: Uniswap v4 contracts

```
node scripts/verify/v6-v4-contracts.mjs
git clone --depth 1 https://github.com/Uniswap/v4-core      && forge build src/PoolManager.sol
git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/Uniswap/v4-periphery \
  && forge build src/lens/StateView.sol src/lens/V4Quoter.sol src/PositionManager.sol
node scripts/verify/v6-bytecode-diff.mjs <v4-core> <v4-periphery>
```

| Contract | Bytes | Codehash | Canonical diff |
|---|---|---|---|
| PoolManager `0x8366…0951` | 24,009 | `0xbd388118…5626` | **identical** to v4-core@`bea7f6d` after masking its one immutable (= its own address, NoDelegateCall) |
| StateView `0xf333…673b` | 3,531 | `0x7d9c591e…78a6` | **identical** to v4-periphery@`1e1d8e9` after masking immutables |
| V4Quoter `0x8Dc1…8F94` | 6,118 | see json | same size, 4,654 bytes differ vs periphery HEAD: **not verified** (deployed from an earlier commit; not needed on-chain by Barrow) |
| PositionManager `0x58da…4fA7` | 23,877 | see json | 20,013 bytes at HEAD: **not verified** (older commit; treasury-only use) |
| Permit2 `0x0000…8BA3` | 9,152 | `0x5208783f…7fca` | `DOMAIN_SEPARATOR()` equals the canonical EIP-712 domain for ("Permit2", 4663, address) |

Wiring: StateView, V4Quoter, PositionManager, PositionDescriptor and both Universal Routers all report `poolManager()` = `0x8366…0951`; PositionManager `permit2()` = canonical Permit2. `Deploy.s.sol` now refuses to run unless `POOL_MANAGER.codehash` equals the V6 value.

**V7:** both Universal Routers are live (24,546 / 24,380 bytes) and point at the same PoolManager. Barrow has no router dependency; the Uniswap page itself was not re-read (not reachable from the sandbox).

## V8: live v4 pool inventory

```
node scripts/verify/v8-pools.mjs          # pinned block 140,237,646; PoolManager deployed at block 9,070
```
Method: all PoolManager `Initialize` logs from block 9,070 to head, filtered on **both** indexed currencies being one of
USDG, WETH, cbBTC, native ETH, USDC, USDT, TSLA, NVDA, AAPL, SPY, QQQ, COIN, MSTR, SLV, USO, GLD; then StateView
`getSlot0`/`getLiquidity` at the pinned block (Multicall3). Depth = **in-range virtual reserves** (L/√P and L·√P)
valued at the feeds, a depth proxy for concentrated liquidity, **not TVL**. Deviation = pool price vs feed ratio.

Result: **3,734** pools found, **523** with in-range liquidity, 3,211 empty. Hookless pools passing the listing rule
(≥ $25k in-range, |dev| ≤ 150 bps) for Barrow's spot pairs (selection; full list in the json):

| Pair | Fee | Tick sp. | Hooks | In-range virtual $ | Dev (bps) | PoolId |
|---|---|---|---|---|---|---|
| SPY / USDG | 3000 | 60 | none | 13.27M | +13 | `0xfe2a80bb…26cd` |
| SPY / USDG | 100 | 1 | none | 12.17M | +42 | `0xe1ae6a4c…3288` |
| USDG / AAPL | 3000 | 60 | none | 9.42M | +15 | `0xc748f467…8fdb` |
| TSLA / USDG | 3000 | 60 | none | 4.05M | +23 | `0x8517f807…d32e` |
| USDG / MSTR | 2500 | 25 | none | 1.29M | −8 | `0x319bac87…7cfe` |
| USDG / NVDA | 3000 | 60 | none | 300k | +12 | `0x3bb34a44…4bf1` |
| USDG / USO | 1200 | 15 | none | 261k | −14 | `0x1f2ad5a2…6420` |
| USDG / COIN | 10000 | 200 | none | 259k | +76 | `0x007a13fa…db31` |
| **WETH / USDG** | **200** | **4** | none | **161k** | **+28** | `0x84bd4e2d…d0b6` |
| SLV / USDG | 4900 | 49 | none | 100k | −35 | `0xd370de96…10d0` |
| USDG / cbBTC | 1500 | 15 | none | 89k | −30 | `0x94c62eeb…e48a` |

Notes:
- The deepest ETH/USDG pools use **native ETH** (e.g. dynamic-fee hooked pool `0xbac3…` ≈ $25.8M; hookless 100/1 ≈ $544k). `BarrowRouter` rejects native currency by design, so WETH/USDG 200/4 is the WETH route.
- **QQQ/USDG and GLD/USDG exist only as hooked dynamic-fee pools** (hooks `0x08E5…A080`, `0xB608…`). Hooked third-party pools need source review before listing (V8 rule); not done yet.
- Some hooked pools are far off-feed (e.g. a USDG/NVDA pool at −3,737 bps, SPY/USDG `0xcb41…` at +799 bps), exactly what the deviation guard is for.
- Fork tests swap for real through the WETH/USDG 200/4 pool and the SPY/USDG 3000/60 pool (see evidence).

## V9: BarrowHook mining (fork)

`Deploy.s.sol` mines a CREATE2 salt against the deterministic proxy `0x4e59…956C` until the address's low 14 bits
equal `0x20C4`. On the fork at block 140,237,646 the anvil-key-0 deployer produced hook `0xB6f631cE7f77CBF9f9Be8F576Fb816a5536Ee0C4`
(low bits `0x20C4`). A USDG/WETH pool with that hook was initialised on the **real PoolManager**, rejected before registry
approval (beforeInitialize), accepted after, given liquidity and swapped both ways; see `docs/evidence/fork-tests.md`.

## V10: feed cadence (7-day round-history walk)

```
node scripts/verify/v10-feeds.mjs          # block 140,227,515; WINDOW_H=168, MAX_ROUNDS=600
```
Heartbeat estimate = **largest gap observed** between consecutive rounds in the window (a lower bound on the configured
heartbeat; it is only reached if price stayed inside the deviation band that long). "Weekday max" excludes gaps
that start or end on Sat/Sun or exceed 20 h.

| Feed | Rounds | Window | Median gap | p95 | **Max gap** | Weekday max | Age at read |
|---|---|---|---|---|---|---|---|
| BTC/USD | 211 | 168 h | 27 min | 3.1 h | **7.8 h** | 4.7 h | 37 min |
| CBBTC/USD | 211 | 176 h | 25 min | 3.4 h | **7.8 h** | 5.5 h | 36 min |
| ETH/USD | 211 | 169 h | 28 min | 2.6 h | **8.8 h** | 3.2 h | 41 min |
| USDG/USD | 11 | 258 h | 24.0 h | 24.0 h | **24.0 h** (86,427 s) | n/a | 18.1 h |
| USDC/USD | 11 | 258 h | 24.0 h | 24.0 h | **24.0 h** | n/a | 18.1 h |
| USDT/USD | 11 | 258 h | 24.0 h | 24.0 h | **24.0 h** | n/a | 18.0 h |
| WBTC/USD | 191 | 170 h | 32 min | 3.4 h | **11.9 h** | 4.6 h | 2.1 h |
| TSLA/USD | 141 | 181 h | 22 min | 4.5 h | 50.1 h (weekend) | 8.5 h | 16 min |
| NVDA/USD | 231 | 176 h | 15 min | 2.0 h | 51.8 h | 14.2 h | 24 min |
| AAPL/USD | 51 | 211 h | 59 min | 13.6 h | 52.1 h | **18.3 h** | 7.9 h |
| SPY/USD | 31 | 181 h | 3.5 h | 15.6 h | 57.0 h | **15.6 h** | 1.9 h |
| QQQ/USD | 61 | 179 h | 1.3 h | 9.4 h | 53.0 h | 10.6 h | 43 min |
| COIN/USD | 241 | 173 h | 16 min | 2.1 h | 50.1 h | 3.2 h | 1 min |
| MSTR/USD | 391 | 169 h | 10 min | 1.1 h | 48.9 h | 2.9 h | 1.1 h |
| SLV/USD | 151 | 174 h | 34 min | 2.9 h | 51.5 h | 5.4 h | 42 min |
| USO/USD | 81 | 186 h | 1.3 h | 6.2 h | 53.5 h | 7.8 h | 1.3 h |

Findings that change configuration:
1. **Crypto feeds go up to 7.8 to 8.8 h without an update** (BTC, ETH, cbBTC). A 3 h `maxAge` (the previous placeholder in
   `Deploy.s.sol` and in `packages/config/src/feeds.ts`) would put the spot oracle guard and perps opens into
   `OracleStale` several times a week. `Deploy.s.sol` now uses **10 h** for ETH (WETH token) and BTC/ETH market opens
   (`maxAgeCloseSec` 12 h); USDG stays 26 h (24 h heartbeat confirmed). `packages/config/src/feeds.ts` (owned by
   another workstream) still says 3 h for BTC/ETH/WBTC and must be aligned.
2. Stock/ETF feeds show **weekday gaps up to 15 to 18 h** (AAPL, SPY): overnight closures are not covered by updates, so
   the "24/5" schedule claim is **not supported** by this sample. A 2 h `maxAgeOpenSec` for stock perps will put those
   markets in close-only for most of each night. This is a product decision (it is also the safe default); recorded,
   not changed.
3. Sample is 7 days including one weekend; spec asks ≥ 72 h incl. a weekend: met. Re-run before mainnet.

## V11: L2 sequencer uptime feed
**Not found / not verified.** No address is known for 4663 and the Chainlink directory could not be read (V14).
`SequencerHeartbeat` stays the guard.

## V12: stock tokens

```
node scripts/verify/v12-stocks.mjs
```
All ten tokens (TSLA, NVDA, AAPL, SPY, QQQ, COIN, MSTR, SLV, USO, GLD): 283-byte runtime, codehash
`0x6c1fdd40…5630` (**matches** the §2.2 fingerprint), EIP-1967 beacon `0xe10b6f6B275de231345c20D14Ab812db62151b00`
whose `implementation()` = `0xb35490d6f9163DE4F80d88dc75c3516eb64C5aE2` (**matches**), 18 dp, `oraclePaused()` = false.
`uiMultiplier()`: NVDA 1.001882, AAPL 1.001091, SPY 1.001718, QQQ 1.000701, others 1.000000 (matches §2.2).

Deny-list re-read: impostor WBTC (44-byte clone, 18 dp, 1e9 supply); empty cbBTC (supply 1); `0x3bde…674c` no code;
`0x1c8a…80F4` "GameStop • Robinhood Token"/GME 44-byte clone (not the stock fingerprint); `0xFED5…918e` and
`0xC7C2…ff7` "Trump Media"/DJT, 3,248 and 1,864 bytes (not the fingerprint). None match the stock fingerprint →
deny-listing them is consistent.

**Not verified:** creator `0x4783…C046` (needs an explorer/trace API), feed schedule and "multiplier already in feed"
(docs claims; V10 gaps contradict a strict 24/5 schedule), corporate-action pause semantics (only the current value is
readable).

## V13: gold feed
**None found.** No GLD/XAU feed address known; directory unreadable (V14). GLD-USD stays gated. (A GLD/USDG pool exists
only behind a third-party hook, V8.)

## V14: Chainlink directory re-read

```
node scripts/verify/v14-directory.mjs
curl https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json
```
**Not verified.** Node: `getaddrinfo ENOTFOUND`; curl through the sandbox egress proxy: `CONNECT 403` (host not on this
session's network allowlist). Per §2.3 a missing V14 **blocks mainnet deploy**; run the script from a machine that can
reach the directory and commit the updated `docs/verification.json`.

## Not verifiable from this sandbox (summary)
Issuer documentation (Coinbase, Paxos, Circle, Tether), Robinhood docs, Uniswap deployments page, Chainlink directory,
block explorer API (Cloudflare challenge), testnet 46630, stock-token creator address. V15 to V26 are counsel / owner items
and were not attempted.
