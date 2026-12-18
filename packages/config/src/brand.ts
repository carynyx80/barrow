// Every user-visible brand value lives here. Palette follows the owner's uniference.app system.
export const brand = {
  name: "Barrow",
  ticker: "$BARROW",
  tagline: "Hear the call. Make the trade.",
  taglineAlts: ["The floor is live.", "Copy it or fade it. Three minutes.", "Your desk, on air."],
  socials: { github: "https://github.com/carynyx80/barrow", x: "https://x.com/Barrowork", xHandle: "@Barrowork", telegram: "" },
  colors: {
    bg: "#000000", surface: "#0d0d0e", surface2: "#161618", line: "#242427",
    text: "#f6f6f7", muted: "#86868e",
    accent: "#ff37c7", accentHover: "#ff5fd3", accentSoft: "#ff7ed9",
    long: "#7ee0a1", short: "#ff6b6b", warn: "#f5b84a", tally: "#ff6b6b",
  },
  radii: { box: 24, card: 18, btn: 20, pill: 999, sm: 12 },
  chain: { id: 4663, name: "Robinhood Chain" },
  audit: { reportUrl: "" },
  legal: {
    notAffiliated: "Barrow is an independent project, not affiliated with Robinhood or any issuer.",
    riskUrl: "/docs/risk", termsUrl: "/docs/terms",
  },
  intro: { durationMs: 4500, showOncePerSession: true },
  audio: { masterGain: 0.6, startMuted: false },
} as const;
