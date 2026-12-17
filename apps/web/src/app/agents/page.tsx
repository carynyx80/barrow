import type { Metadata } from "next";
import { AgentsView } from "@/components/Previews";
export const metadata: Metadata = { title: "Agents" };
export default function Page() { return <AgentsView />; }
