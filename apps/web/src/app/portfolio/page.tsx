import type { Metadata } from "next";
import { AccountDesk } from "@/components/AccountDesk";
export const metadata: Metadata = { title: "Portfolio" };
export default function Page() { return <AccountDesk />; }
