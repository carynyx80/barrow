# Evidence — deploy simulation (SIMULATED, NOT DEPLOYED)

> **Everything on this page is a simulation.** No transaction was broadcast. The addresses below are what
> `forge script` computed on a local fork for a throwaway public key (anvil default account #0,
> `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`). They are **not** Barrow contracts and must never be used, linked
> or shown in the app. A real deployment writes `contracts/deployments/4663.json` (only on `--broadcast`) and
> `packages/config/deployments/4663.json`; neither exists.

- Date: 2026-12-17, against the live head of `https://rpc.mainnet.chain.robinhood.com` at unix time 1797503056 (≈ block 140.24M; forge's dry-run output does not record the exact fork block).
- Command (no `--broadcast`):

```bash
cd contracts
DEPLOYER_PRIVATE_KEY=<anvil key #0> \
BARROW_GOV_OWNER=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 \
BARROW_GUARDIAN_OWNER=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC \
BARROW_TREASURY=0x90F79bf6EB2c4f870365E785982E1f101E93b906 \
BARROW_INSURANCE=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 \
PERPS_ENABLED=false \
forge script script/Deploy.s.sol --fork-url https://rpc.mainnet.chain.robinhood.com
```
(all five addresses are anvil's public default accounts — placeholders for the Safes in V26)

Result:
```
Script ran successfully.
SIMULATION ONLY - nothing written. Simulated addresses:
Chain 4663
Estimated gas price: 0.040048001 gwei
Estimated total gas used for script: 31416403
Estimated amount required: 0.001258164138760403 ETH
SIMULATION COMPLETE. To broadcast these transactions, add --broadcast and wallet configuration(s) to the previous command.
```

34 simulated transactions: 13 CREATE + 1 CREATE2 (hook, via `0x4e59…956C`) + 20 wiring / registry / governor-handover
calls (`initImplementation`, `setWiring` ×2, `setPerps` ×2, `setNotifier` ×3, `setHookAllowed`, `addToken` USDG + WETH,
`setGovernor` ×9). No perps markets (PERPS_ENABLED=false).

| Contract | SIMULATED address (throwaway deployer, do not use) |
|---|---|
| BarrowGovernor | 0xB4f34879C2c3db50934E5069CE01fD5EcE3Aa051 |
| Guardian | 0x5A887c0A3450DcFD7bdA656894Aeba6272BA5bA7 |
| BarrowRegistry | 0xb84De814F9834d600039a0151E7f0105e1Fcf923 |
| BarrowOracle | 0x8FbA866bb0Cf8f07F69d56440a9CCEeb62643787 |
| SequencerHeartbeat | 0xe1647c832E112c532C79bDf3cFD05362b6e8c744 |
| BarrowVault | 0x36C6262F266386f1011e03a5882A0B6AC6940c95 |
| BarrowAccountFactory | 0x41dBB528b5662caD3b8183754C0517b409E00Fa8 |
| BarrowAccount (impl) | 0x48D662D1D10505f9bf25c993f30c40118A37E7a2 |
| BarrowCalls | 0x60aC4593ecea0B22216218c4D0f27533ebB01CB6 |
| BarrowPerps | 0xa0945a7aC164287B4e6B8f234337820807074a29 |
| BarrowFeeRouter | 0x9771321265cAD7049903EaF4a574Eab51fD97378 |
| BarrowRouter | 0x8E02433C31B51ABe3Ac65908d59eF82ddB52714F |
| BarrowHook (mined, low bits 0x20C4) | 0xB6f631cE7f77CBF9f9Be8F576Fb816a5536Ee0C4 |
| BarrowSessionManager | 0x426dcD4fa088D7b33797Da0002bF36a669B398D5 |

The real deployer's addresses will differ (they depend on the deployer address and nonce; the hook salt is re-mined).

## Script changes made while hardening (2026-12-17)
- `run()` refuses unless `PoolManager.codehash` equals the V6 value and the CREATE2 proxy codehash equals the V1 value.
- `PERPS_ENABLED=true` requires `docs/legal-signoff.md` to exist (`vm.exists`; `foundry.toml` grants read on `../docs`).
- `deployments/4663.json` is written **only** in a `--broadcast` context (`vm.isContext(ScriptBroadcast)`); dry runs
  and fork tests just log. Dry-run artefacts under `contracts/broadcast/*/*/dry-run/` are git-ignored.
- Per-feed max ages from V10: ETH 10 h (was 3 h — would have tripped the spot oracle guard several times a week),
  BTC/ETH market open 10 h / close 12 h (perps still off), USDG 26 h.
- `run()` reads env and calls `deployWith(Config)`; fork tests call `deployWith` directly (same code, no process-env
  mutation, safe under parallel test execution). Re-run after this refactor (unix 1797504232) reproduced identical
  simulated addresses and gas (31,416,403).
