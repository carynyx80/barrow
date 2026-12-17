/**
 * zod input schemas for the Squawk MCP tools (spec §9.4).
 * Shapes are ZodRawShapes so they plug straight into McpServer.registerTool; `z.object(shape)` gives the full schema.
 */
import { z } from "zod";
import { markets } from "@squawk/config";

const marketIds = markets.map((m) => m.id) as [string, ...string[]];

export const MarketId = z
  .string()
  .min(3)
  .max(20)
  .transform((s) => s.trim().toUpperCase())
  .refine((s) => marketIds.includes(s), { message: `Unknown market. Known: ${marketIds.join(", ")}` })
  .describe(`Perp market id, one of ${marketIds.join(", ")}`);

export const Side = z.enum(["long", "short"]).describe("Position side");
const UsdAmount = z.number().positive().max(10_000_000).describe("USD amount (whole dollars, decimals allowed)");
const Leverage = z.number().min(1).max(25).describe("Leverage multiple (bounded on-chain per market kind: crypto ≤ 25×, equity/ETF ≤ 5×)");
const PositionId = z.string().regex(/^\d{1,78}$/, "positionId must be a decimal integer").describe("SquawkPerps position id");
const CallId = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "callId must be a 0x-prefixed bytes32").describe("SquawkCalls call id (bytes32)");
const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x address");

export const shapes = {
  list_markets: {},
  get_market: { id: MarketId },
  get_quote: {
    venue: z.enum(["perp", "spot"]).default("perp").describe("perp (vAMM) or spot (AMM)"),
    market: MarketId.optional().describe("Perp market id (venue=perp)"),
    side: Side.optional(),
    sizeUsd: UsdAmount.optional().describe("Position notional in USD at index (venue=perp)"),
    leverage: Leverage.optional().describe("Leverage; margin = sizeUsd / leverage (venue=perp)"),
    tokenIn: z.string().max(16).optional().describe("Spot: token symbol in"),
    tokenOut: z.string().max(16).optional().describe("Spot: token symbol out"),
    amountIn: z.string().regex(/^\d+(\.\d+)?$/).optional().describe("Spot: decimal amount in"),
  },
  get_account: { owner: Address.describe("Wallet address that owns the Squawk account") },
  get_positions: { account: Address.describe("Squawk account address (or owner wallet)") },
  place_order: {
    market: MarketId,
    side: Side,
    sizeUsd: UsdAmount,
    leverage: Leverage,
    limitPrice: z.number().positive().optional().describe("Worst acceptable average fill (long: max, short: min)"),
  },
  reduce_position: { positionId: PositionId, sizeUsd: UsdAmount.describe("Notional to close, USD at index") },
  close_position: { positionId: PositionId },
  list_open_calls: { gangId: z.string().max(64).optional().describe("Filter to one Gang") },
  copy_call: { callId: CallId, sizeUsd: UsdAmount, leverage: Leverage },
  fade_call: { callId: CallId, sizeUsd: UsdAmount, leverage: Leverage },
  get_session_limits: {},
} as const;

export type ToolName = keyof typeof shapes;
export const schemas = Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, z.object(v)])) as {
  [K in ToolName]: z.ZodObject<(typeof shapes)[K]>;
};
export type ToolInput<K extends ToolName> = z.infer<(typeof schemas)[K]>;

export const READ_TOOLS = ["list_markets", "get_market", "get_quote", "get_account", "get_positions", "list_open_calls", "get_session_limits"] as const;
export const WRITE_TOOLS = ["place_order", "reduce_position", "close_position", "copy_call", "fade_call"] as const;
