import type { Metadata } from "next";
import { TradeView } from "@/components/TradeView";

export async function generateMetadata({ params }: { params: Promise<{ market: string }> }): Promise<Metadata> {
  const { market } = await params;
  return { title: `${decodeURIComponent(market).toUpperCase()} perps` };
}
export default async function TradePage({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params;
  return <TradeView marketId={decodeURIComponent(market).toUpperCase()} />;
}
