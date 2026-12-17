// Pinned evidence snapshots, copied from docs/verification.json and docs/evidence/deploy-simulation.md.
// These are dated reference readings, shown with their block and source. They are not live data.

export interface PoolRef { pair: string; fee: number; tickSpacing: number; usd: number; devBps: number; poolId: string }

/** V8: Uniswap v4 pool scan on Robinhood Chain. Pools that meet the listing rule, by in-range depth. */
export const v8 = {
  id: "V8",
  block: 140237646,
  ranAt: "2026-12-17T10:28:49.355Z",
  poolsScanned: 3734,
  poolsWithLiquidity: 523,
  candidates: 34,
  listingRule: "in-range virtual USD \u2265 25,000, |pool\u2212feed| \u2264 150 bps, no hook (hooked pools need source review)",
  method: "Initialize logs filtered by watched currencies; StateView at pinned block; depth = in-range virtual reserves valued at feeds",
  /** Every pool that meets the listing rule, deepest first. */
  pools: [
    { pair: "ETH(native)/WETH", fee: 500, tickSpacing: 1, usd: 344535212, devBps: -2, poolId: "0x207783b44fcb4359b281e8040bf476b69cfebf1c93021a11923277ced238d1bc" },
    { pair: "SPY/AAPL", fee: 350, tickSpacing: 4, usd: 43691222, devBps: 40, poolId: "0xeab0adac76db99a233ed077ca6be7a3f708baee6f98b17df69f7e1a07d1dc2e4" },
    { pair: "SPY/QQQ", fee: 200, tickSpacing: 2, usd: 39932948, devBps: 22, poolId: "0x8493982435e4273028008cd181c84c0d6a548f96792fdb5acddcbb6a8c82d305" },
    { pair: "SPY/USDG", fee: 3000, tickSpacing: 60, usd: 13271743, devBps: 13, poolId: "0xfe2a80bb5618fd14984b92ca6d45bf5ba67443ddb1435e28b2e48df2fc1526cd" },
    { pair: "SPY/USDG", fee: 100, tickSpacing: 1, usd: 12165246, devBps: 42, poolId: "0xe1ae6a4c6ccc9f037389a8d50a4f577bde1a9fe01d85d88ecbbd39955ce53288" },
    { pair: "SPY/TSLA", fee: 350, tickSpacing: 4, usd: 11959293, devBps: 23, poolId: "0x3ea70ce0b34473692549f97e630a1d82dc05cea94fa55f81b50f10c8c6d8186f" },
    { pair: "USDG/AAPL", fee: 3000, tickSpacing: 60, usd: 9421415, devBps: 15, poolId: "0xc748f4671a867db48b552f6b7650bf3255e05f80f00e3f7aad1b17ccb7898fdb" },
    { pair: "SPY/QQQ", fee: 500, tickSpacing: 5, usd: 4178169, devBps: 20, poolId: "0xf38009b348295f907c1f2e22aba84d731de3b7360d312881df1c206e85ea3b0b" },
    { pair: "TSLA/USDG", fee: 3000, tickSpacing: 60, usd: 4049688, devBps: 23, poolId: "0x8517f8071ae5b831b738052f12125e8e3d6c158b78728aa44ce3b25e5104d32e" },
    { pair: "SPY/USDG", fee: 500, tickSpacing: 5, usd: 3989463, devBps: 42, poolId: "0xe5923c8a8be481ec89a2ca784a2bbfa4235de6d88f92260fd66b660c4babf907" },
    { pair: "SPY/NVDA", fee: 250, tickSpacing: 3, usd: 2957032, devBps: 38, poolId: "0xda14bf8a87711e1f30dbe620f2df3fdf371f7503f1a72202d15631f657651ec0" },
    { pair: "USDG/MSTR", fee: 2500, tickSpacing: 25, usd: 1288969, devBps: -8, poolId: "0x319bac87e616a89e241c10aeb8afd4892a852cdd8b373cd9765ecddc40b87cfe" },
    { pair: "ETH(native)/NVDA", fee: 500, tickSpacing: 10, usd: 705157, devBps: 28, poolId: "0x71f9660f9535e3e81d720696a58ea80274da8b2c6eb7c3acb22611d977439a5c" },
    { pair: "ETH(native)/cbBTC", fee: 2500, tickSpacing: 25, usd: 576967, devBps: 21, poolId: "0x685818c6aa03ad808aa4a6b6087b91c8f070b3eb17739f9e5785ce6ec7bfcc1f" },
    { pair: "ETH(native)/USDG", fee: 100, tickSpacing: 1, usd: 543613, devBps: 30, poolId: "0x24107d152f14a76d292123265ae3f3c71f863fc2f4ef7ba49d64e78d28ea379e" },
    { pair: "USDG/NVDA", fee: 3000, tickSpacing: 60, usd: 300066, devBps: 12, poolId: "0x3bb34a44f1b2b5f32c034c38a53065a521a47b199700fa9bd19d60985ff24bf1" },
    { pair: "USDG/USO", fee: 1200, tickSpacing: 15, usd: 260966, devBps: -14, poolId: "0x1f2ad5a274a776d8e1408292bde1d92d8fa7b6444acf14ad60b9c3e4e5b66420" },
    { pair: "USDG/COIN", fee: 10000, tickSpacing: 200, usd: 258761, devBps: 76, poolId: "0x007a13fa152f6dc383cad20a8eaab4e1e2538b606936eae2a424f8aa47d6db31" },
    { pair: "USDG/NVDA", fee: 100, tickSpacing: 1, usd: 218857, devBps: -4, poolId: "0x6444a8e0b267406a15db74ca00c4a24bdfa81ed3180f5b6d0851f8ed6f4f29c5" },
    { pair: "ETH(native)/USDG", fee: 460, tickSpacing: 9, usd: 215050, devBps: 31, poolId: "0x54f7883914619af9105355bf83ed678bcf9f63560218ac61c9963b9503d0ba32" },
    { pair: "SPY/NVDA", fee: 200, tickSpacing: 2, usd: 175763, devBps: 79, poolId: "0x1583c9c29587ae06dfcdb3e92eb43291a9747069964ea290543ec2f3a89980bd" },
    { pair: "WETH/NVDA", fee: 1000, tickSpacing: 2, usd: 167361, devBps: 38, poolId: "0x647836c4965c512f0d82a2128abe7826eacf5a79d2dbed252a89ba5c591d1e87" },
    { pair: "WETH/USDG", fee: 200, tickSpacing: 4, usd: 160521, devBps: 28, poolId: "0x84bd4e2d8be11aeb0afc1195b38f587b61e90068548f1063fdbe448fb8cad0b6" },
    { pair: "SLV/USDG", fee: 4900, tickSpacing: 49, usd: 99552, devBps: -35, poolId: "0xd370de962c3bba6c699ccd1119eca00d7e536fef095012e5a7a50903d37e10d0" },
    { pair: "SPY/TSLA", fee: 9000, tickSpacing: 90, usd: 93313, devBps: 98, poolId: "0x51c047c4667274fdd681cfd0685d09467d194e3acee2c6655fd68dbb619e7222" },
    { pair: "USDG/cbBTC", fee: 1500, tickSpacing: 15, usd: 88566, devBps: -30, poolId: "0x94c62eebf6454231b2fcd0259ede448ae3c6ad8617718cd88dab20b30cfae48a" },
    { pair: "ETH(native)/cbBTC", fee: 375, tickSpacing: 4, usd: 88374, devBps: 5, poolId: "0xa3ea8bcc4942ddb59a7a1fca1281bc9c869bcca3d99804d412f40b98bbebc80f" },
    { pair: "COIN/cbBTC", fee: 2500, tickSpacing: 25, usd: 79713, devBps: -11, poolId: "0xa0eff919d3cff0eab35e9884543e9334edd1b4d2cfa6cc9f8f3982d9aa737308" },
    { pair: "ETH(native)/TSLA", fee: 50000, tickSpacing: 1000, usd: 67269, devBps: 50, poolId: "0xb2a6d67bf3fc511d11cac788a531655f5a7b60cd31c8ff386f0476121741e751" },
    { pair: "cbBTC/MSTR", fee: 2500, tickSpacing: 25, usd: 59283, devBps: 12, poolId: "0x70acec10bf24e34d490f4562e642bf1dd389378344e98b1f49a2d4f171490c23" },
    { pair: "cbBTC/MSTR", fee: 10000, tickSpacing: 100, usd: 53504, devBps: 124, poolId: "0x4cf59a0ce9d864c40751c875935e46e9f5eecc97b8c6d5d8af5c7a4c907f00af" },
    { pair: "ETH(native)/MSTR", fee: 2500, tickSpacing: 25, usd: 49316, devBps: 20, poolId: "0x1dae69f15c48eef452c79360cc8df58f5d5c3c1e6324ff8777d58c1feb053cdc" },
    { pair: "ETH(native)/USDG", fee: 500, tickSpacing: 10, usd: 47184, devBps: 34, poolId: "0x387bf619da4d3fb62bb276482693dba1b9b3520f573cabdfe033384a24125982" },
    { pair: "SPY/TSLA", fee: 500, tickSpacing: 5, usd: 47156, devBps: 31, poolId: "0xa821b3724b451b22476c5347471b2a96d185b86af8760f226273e34ab4b2b8a0" },
  ] as PoolRef[],
};

/** Deploy dry run on a local fork. SIMULATED: nothing was broadcast, and its throwaway addresses are deliberately not shown. */
export const deploySim = {
  date: "2026-12-17",
  transactions: 34,
  creates: 14,
  gas: 31416403,
  estEth: "0.001258",
  source: "docs/evidence/deploy-simulation.md",
};
