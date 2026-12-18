// Masthead sections. Numbers are fixed: keys 1–9 and 0 jump straight to a section.
export interface Channel { n: string; key: string; href: string; label: string; stage: number }
export const channels: Channel[] = [
  { n: "01", key: "1", href: "/", label: "Floor", stage: 1 },
  { n: "02", key: "2", href: "/trade/BTC-USD", label: "Trade", stage: 1 },
  { n: "03", key: "3", href: "/spot", label: "Spot", stage: 1 },
  { n: "04", key: "4", href: "/gangs", label: "Gangs", stage: 1 },
  { n: "05", key: "5", href: "/live", label: "Live", stage: 2 },
  { n: "06", key: "6", href: "/leaderboard", label: "Leaderboard", stage: 1 },
  { n: "07", key: "7", href: "/vault", label: "House", stage: 1 },
  { n: "08", key: "8", href: "/agents", label: "Agents", stage: 1 },
  { n: "09", key: "9", href: "/proof", label: "Proof", stage: 1 },
  { n: "10", key: "0", href: "/docs", label: "Docs", stage: 1 },
];

export const isActive = (path: string, href: string) => {
  if (href === "/") return path === "/";
  const root = "/" + href.split("/")[1];
  return path === href || path.startsWith(root + "/") || path === root;
};
export const channelFor = (path: string) => channels.find((c) => isActive(path, c.href)) ?? null;
