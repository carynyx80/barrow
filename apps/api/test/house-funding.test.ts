import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, type Hex, type Log, type TransactionReceipt } from "viem";
import { parseFixed } from "@squawk/perps-math";
import { db } from "../src/db";
import { creditConfirmed, setReceiptSource, sweepHouseFunders, transferEvent } from "../src/deposits";
import { env } from "../src/env";
import { USDG_ADDRESS } from "../src/house";
import { balanceOf, HOUSE, reconcile } from "../src/ledger";
import { A, B, fund, reset, setup } from "./helpers";

beforeAll(setup);
beforeEach(reset);
afterEach(() => env.houseFunders.clear());

const TX = `0x${"ef".repeat(32)}` as Hex;
async function pendingDeposit(from: string, usdg: string) {
  const value = parseFixed(usdg, 6);
  await db().query("INSERT INTO deposits (tx_hash, log_index, block_number, from_address, amount) VALUES ($1, 0, 100, $2, $3)", [TX, from, value.toString()]);
  const log = {
    address: USDG_ADDRESS as Hex,
    topics: encodeEventTopics({ abi: [transferEvent], eventName: "Transfer", args: { from: from as Hex, to: env.companyWallet as Hex } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "uint256" }], [value]),
    blockHash: `0x${"ab".repeat(32)}`, blockNumber: 100n, logIndex: 0, transactionHash: TX, transactionIndex: 0, removed: false,
  } as Log;
  setReceiptSource(async () => ({ status: "success", logs: [log], blockNumber: 100n }) as unknown as TransactionReceipt);
}

describe("house funding addresses", () => {
  it("credits a deposit from a funding address to the house, not to a user", async () => {
    env.houseFunders.add(A);
    await pendingDeposit(A, "2");
    expect(await creditConfirmed(1000)).toBe(1);
    expect((await balanceOf(A)).available).toBe(0n);
    expect((await balanceOf(HOUSE)).available).toBe(parseFixed("2", 6));
    expect((await reconcile()).ok).toBe(true);
  });
  it("credits ordinary senders to their own balance", async () => {
    env.houseFunders.add(A);
    await pendingDeposit(B, "2");
    await creditConfirmed(1000);
    expect((await balanceOf(B)).available).toBe(parseFixed("2", 6));
  });
  it("moves an existing balance of a funding address to the house, once", async () => {
    await fund(A, "1");
    env.houseFunders.add(A);
    expect(await sweepHouseFunders()).toBe(1);
    expect(await sweepHouseFunders()).toBe(0);
    expect((await balanceOf(A)).available).toBe(0n);
    expect((await reconcile()).ok).toBe(true);
  });
});
