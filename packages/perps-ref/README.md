# perps-ref

Integer-only Python reference for the Squawk perps math (spec §7.2), mirroring `contracts/src/perps/VammMath.sol`
operation-for-operation (same rounding, Solidity-style signed truncation).

```bash
python3 test_perps_ref.py   # self-checks
python3 gen_kat.py          # writes kat/{vamm,funding,liquidation,profit_cap}.json
```

KAT files store every integer as a decimal string. They are consumed by `contracts/test/kat/Kat.t.sol`
(`vm.parseJson*`) and must match to the wei. The TypeScript twin (`packages/perps-math`) should consume the same files.
