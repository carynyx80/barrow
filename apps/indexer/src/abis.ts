/**
 * Event ABIs. Prefer the compiled ABIs in contracts/out when present (local builds);
 * otherwise use these hand-written signatures, which match contracts/src exactly.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAbi, type Abi, type AbiEvent } from "viem";

const handWritten = {
  SquawkCalls: parseAbi([
    "event CallPosted(bytes32 indexed id, address indexed callerAccount, bytes32 indexed gangId, uint8 venue, bytes32 market, uint8 side, uint256 sizeUsd, uint256 fill, uint256 indexAtPost, uint8 leverage, uint64 windowEnds)",
    "event Copied(bytes32 indexed id, address indexed account, bool isFade, uint256 sizeUsd)",
    "event CallerExitedEarly(bytes32 indexed id)",
    "event GangCreated(bytes32 indexed gangId, address indexed owner)",
    "event GangOwnerTransferred(bytes32 indexed gangId, address indexed owner)",
  ]),
  SquawkPerps: parseAbi([
    "event PositionOpened(uint256 indexed id, address indexed account, bytes32 indexed market, bool isLong, uint256 size, uint256 fill, uint256 indexPrice, uint256 marginUsdg, uint256 feeUsdg, bytes32 callId)",
    "event PositionDecreased(uint256 indexed id, address indexed account, uint256 sizeClosed, uint256 fill, uint256 indexPrice, int256 pnlUsd, int256 fundingUsd, uint256 feeUsdg, uint256 payoutUsdg, bool closed)",
    "event MarginAdded(uint256 indexed id, uint256 amountUsdg)",
    "event Liquidated(uint256 indexed id, address indexed liquidator, uint256 indexPrice, int256 equityUsd, uint256 liqFeeUsdg)",
    "event BadDebt(bytes32 indexed market, uint256 amountUsd)",
    "event FundingUpdated(bytes32 indexed market, int256 ratePerSec, int256 cumFunding)",
  ]),
  SquawkFeeRouter: parseAbi([
    "event Credited(uint8 indexed bucket, address indexed token, uint256 amount, bytes32 indexed callId, bool isFade)",
    "event SlotCredited(uint8 indexed slot, address indexed recipient, address indexed token, uint256 amount)",
    "event CallerPending(bytes32 indexed callId, address indexed token, uint256 amount, uint64 unlockAt)",
    "event CallerReleased(bytes32 indexed callId, address indexed to, address indexed token, uint256 amount)",
    "event CallerForfeited(bytes32 indexed callId, address indexed token, uint256 amount, bool voided)",
    "event Claimed(address indexed recipient, address indexed token, uint256 amount)",
  ]),
} as const;

export type ContractName = keyof typeof handWritten;
const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "contracts", "out");

export function eventAbi(name: ContractName): { abi: Abi; source: "contracts/out" | "hand-written" } {
  const p = join(outDir, `${name}.sol`, `${name}.json`);
  if (existsSync(p)) {
    try {
      const abi = (JSON.parse(readFileSync(p, "utf8")).abi as Abi).filter((x): x is AbiEvent => x.type === "event");
      if (abi.length > 0) return { abi, source: "contracts/out" };
    } catch {
      /* fall back */
    }
  }
  return { abi: handWritten[name] as unknown as Abi, source: "hand-written" };
}
