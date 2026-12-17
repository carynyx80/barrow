import { formatUnits, type Address } from "viem";
import { denylist, feeds, tokens, uniswapV4 } from "@squawk/config";
import { aggregatorAbi, client, codeSize, erc20Abi, getBlockNumber, getChainId, pool, withRetry } from "./chain";
import { logger } from "./log";

const CORE_CONTRACTS = [
  "SquawkRegistry", "SquawkAccountFactory", "SquawkRouter", "SquawkHook", "SquawkCalls", "SquawkFeeRouter",
  "SquawkPerps", "SquawkVault", "SquawkOracle", "SequencerHeartbeat", "SquawkInsurance", "SquawkSessionManager",
  "SquawkGovernor", "Guardian",
];

const CACHE_MS = 5 * 60_000;
let cache: { at: number; value: unknown } | null = null;
let inflight: Promise<unknown> | null = null;

async function build() {
  const [block, chainId] = await Promise.all([getBlockNumber(), getChainId()]);

  const tokenCalls = tokens.flatMap((t) => [
    { address: t.address as Address, abi: erc20Abi, functionName: "decimals" } as const,
    { address: t.address as Address, abi: erc20Abi, functionName: "totalSupply" } as const,
  ]);
  const feedCalls = feeds.flatMap((f) => [
    { address: f.address as Address, abi: aggregatorAbi, functionName: "decimals" } as const,
    { address: f.address as Address, abi: aggregatorAbi, functionName: "description" } as const,
    { address: f.address as Address, abi: aggregatorAbi, functionName: "latestRoundData" } as const,
  ]);
  let results: { status: "success" | "failure"; result?: unknown }[] = [];
  try {
    results = (await withRetry("proof.multicall", () =>
      client.multicall({ contracts: [...tokenCalls, ...feedCalls], allowFailure: true }),
    )) as typeof results;
  } catch (err) {
    logger.error({ err: (err as Error).message?.slice(0, 200) }, "proof multicall failed");
  }
  const res = (i: number) => (results[i]?.status === "success" ? results[i].result : undefined);

  const addresses: Address[] = [
    ...tokens.map((t) => t.address as Address),
    ...Object.values(uniswapV4).map((a) => a as Address),
    ...denylist.map((d) => d.address as Address),
  ];
  const sizes = await pool(addresses, 6, (a) => codeSize(a));
  const sizeOf = new Map(addresses.map((a, i) => [a.toLowerCase(), sizes[i]]));

  const tokenRows = tokens.map((t, i) => {
    const dec = res(i * 2);
    const ts = res(i * 2 + 1);
    const decimals = dec === undefined ? null : Number(dec);
    const cs = sizeOf.get(t.address.toLowerCase()) ?? null;
    return {
      symbol: t.symbol, address: t.address, expectedDecimals: t.decimals, decimals,
      totalSupply: ts === undefined || decimals === null ? null : formatUnits(ts as bigint, decimals),
      totalSupplyRaw: ts === undefined ? null : (ts as bigint).toString(),
      codeSize: cs,
      ok: decimals === t.decimals && cs !== null && cs > 0,
      vId: t.vId, enabled: t.enabled,
    };
  });

  const base = tokens.length * 2;
  const feedRows = feeds.map((f, i) => {
    const dec = res(base + i * 3);
    const desc = res(base + i * 3 + 1);
    const lr = res(base + i * 3 + 2) as readonly [bigint, bigint, bigint, bigint, bigint] | undefined;
    const decimals = dec === undefined ? null : Number(dec);
    const answer = lr && decimals !== null ? formatUnits(lr[1], decimals) : null;
    return {
      id: f.id, address: f.address, description: desc === undefined ? null : String(desc), decimals,
      answer, answerRaw: lr ? lr[1].toString() : null, updatedAt: lr ? Number(lr[3]) : null,
      ok: decimals === f.decimals && !!lr && lr[1] > 0n, vId: f.vId,
    };
  });

  const uniswap = Object.entries(uniswapV4).map(([name, address]) => {
    const cs = sizeOf.get(address.toLowerCase()) ?? null;
    return { name, address, codeSize: cs, ok: cs !== null && cs > 0 };
  });

  const deny = denylist.map((d) => ({ address: d.address, what: d.what, why: d.why, codeSize: sizeOf.get(d.address.toLowerCase()) ?? null }));

  return {
    checkedAt: Math.floor(Date.now() / 1000),
    block,
    chainId,
    tokens: tokenRows,
    feeds: feedRows,
    uniswap,
    denylist: deny,
    contracts: CORE_CONTRACTS.map((name) => ({ name, address: null, status: "not-deployed" as const })),
  };
}

export async function getProof() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (!inflight) {
    inflight = build()
      .then((v) => {
        const degraded = v.block === null || v.tokens.every((t) => t.decimals === null);
        // a degraded read is only cached for 30 s so a transient RPC drop doesn't stick for 5 min
        cache = { at: degraded ? Date.now() - CACHE_MS + 30_000 : Date.now(), value: v };
        return v;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}
