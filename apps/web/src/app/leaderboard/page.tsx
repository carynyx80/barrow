import type { Metadata } from "next";
import { LeaderboardView } from "@/components/Previews";
export const metadata: Metadata = { title: "Leaderboard" };
export default function Page() { return <LeaderboardView />; }
