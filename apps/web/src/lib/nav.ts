import type { IconName } from "@/components/Icon";

export interface NavItem { href: string; label: string; icon: IconName; stage: number }
export const navItems: NavItem[] = [
  { href: "/", label: "Floor", icon: "floor", stage: 1 },
  { href: "/spot", label: "Spot", icon: "spot", stage: 1 },
  { href: "/trade/BTC-USD", label: "Trade", icon: "trade", stage: 2 },
  { href: "/gangs", label: "Gangs", icon: "gangs", stage: 1 },
  { href: "/live", label: "Live", icon: "live", stage: 2 },
  { href: "/leaderboard", label: "Leaderboard", icon: "leaderboard", stage: 2 },
  { href: "/vault", label: "Vault", icon: "vault", stage: 2 },
  { href: "/agents", label: "Agents", icon: "agents", stage: 3 },
  { href: "/proof", label: "Proof", icon: "proof", stage: 1 },
  { href: "/docs", label: "Docs", icon: "docs", stage: 1 },
  { href: "/settings", label: "Settings", icon: "settings", stage: 1 },
];
export const tabItems: NavItem[] = [
  { href: "/", label: "Floor", icon: "floor", stage: 1 },
  { href: "/trade/BTC-USD", label: "Trade", icon: "trade", stage: 2 },
  { href: "/gangs", label: "Gangs", icon: "gangs", stage: 1 },
  { href: "/live", label: "Live", icon: "live", stage: 2 },
  { href: "/portfolio", label: "Me", icon: "user", stage: 1 },
];
export const isActive = (path: string, href: string) => {
  if (href === "/") return path === "/";
  const root = "/" + href.split("/")[1];
  return path === href || path.startsWith(root + "/") || path === root;
};
export const terminalRoute = (path: string) => path.startsWith("/proof") || path.startsWith("/docs");
