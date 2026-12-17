import type { Metadata } from "next";
import { CallReceipt } from "@/components/CallReceipt";
export const metadata: Metadata = { title: "Call receipt" };
export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CallReceipt id={decodeURIComponent(id)} />;
}
