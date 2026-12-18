import type { Metadata } from "next";
import { GuideView } from "@/components/GuideView";
import "./guide.css";

export const metadata: Metadata = {
  title: "How to use",
  description: "How to use Barrow, step by step: connect, deposit USDG, trade, post a call, copy or fade, close, withdraw and check proof of reserves.",
  alternates: { canonical: "/guide" },
};
export default function Page() { return <GuideView />; }
