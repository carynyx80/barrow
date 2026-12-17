import type { Metadata } from "next";
import { HouseView } from "@/components/HouseView";
export const metadata: Metadata = { title: "House book" };
export default function Page() { return <HouseView />; }
