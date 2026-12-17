import type { SVGProps } from "react";

const P: Record<string, React.ReactNode> = {
  floor: <><circle cx="12" cy="12" r="2.2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></>,
  spot: <><path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" /></>,
  trade: <><path d="M7 4v3M7 15v5M17 4v6M17 17v3" /><rect x="5" y="7" width="4" height="8" rx="1" /><rect x="15" y="10" width="4" height="7" rx="1" /></>,
  gangs: <><rect x="3.5" y="4.5" width="17" height="13" rx="3.5" /><path d="M8 21l2.5-3.5" /><circle cx="8.5" cy="9.5" r=".9" fill="currentColor" /><circle cx="12" cy="9.5" r=".9" fill="currentColor" /><circle cx="15.5" cy="9.5" r=".9" fill="currentColor" /><circle cx="8.5" cy="13" r=".9" fill="currentColor" /><circle cx="12" cy="13" r=".9" fill="currentColor" /><circle cx="15.5" cy="13" r=".9" fill="currentColor" /></>,
  live: <><rect x="3" y="6" width="13" height="12" rx="3" /><path d="M16 10.5l5-3v9l-5-3" /><circle cx="7.5" cy="10" r="1.4" fill="currentColor" /></>,
  leaderboard: <><path d="M5 20V12M12 20V5M19 20v-5" /><path d="M3 20h18" /></>,
  vault: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="12" cy="12" r="3.5" /><path d="M12 8.5V7M12 17v-1.5M15.5 12H17M7 12h1.5" /></>,
  agents: <><circle cx="8" cy="15" r="4" /><path d="M11 12l8.5-8.5M16 7l2.5 2.5M14 9l2 2" /></>,
  proof: <><path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z" /><path d="M8.5 12l2.4 2.4L15.5 9.8" /></>,
  docs: <><path d="M5 4.5h9.5L19 9v10.5H5z" /><path d="M14 4.5V9h5M8.5 13h7M8.5 16.5h5" /></>,
  settings: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  soundOn: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.5a7.5 7.5 0 0 1 0 11" /></>,
  soundOff: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h10" /></>,
  close: <><path d="M6 6l12 12M18 6L6 18" /></>,
  chevron: <><path d="M6 9l6 6 6-6" /></>,
  rail: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9.5 4.5v15" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  out: <><path d="M8 16L16 8M9.5 8H16v6.5" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  pause: <><path d="M9 6v12M15 6v12" /></>,
  play: <><path d="M8 5.5l11 6.5-11 6.5z" /></>,
  send: <><path d="M4 12l16-8-6 16-2.5-6.5z" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  wallet: <><rect x="3.5" y="6" width="17" height="13" rx="3" /><path d="M3.5 10h17M15.5 14.5h2" /></>,
  check: <><path d="M5 12.5l4.5 4.5L19 7.5" /></>,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>,
  spark: <><path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l2.8 2.8M15.2 15.2L18 18M18 6l-2.8 2.8M8.8 15.2L6 18" /></>,
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {P[name]}
    </svg>
  );
}
