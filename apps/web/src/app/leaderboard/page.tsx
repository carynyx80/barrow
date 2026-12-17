import type { Metadata } from "next";
import { LeaderboardView } from "@/components/BoardView";
export const metadata: Metadata = { title: "Leaderboard" };
export default function Page() { return <LeaderboardView />; }
