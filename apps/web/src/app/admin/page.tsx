import type { Metadata } from "next";
import { AdminView } from "@/components/AdminView";
export const metadata: Metadata = { title: "Desk admin", robots: { index: false } };
export default function Page() { return <AdminView />; }
