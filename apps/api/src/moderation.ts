/**
 * Server-side chat filter (spec §8.4, threat T11). Rejects common scam/phishing patterns.
 * Links are never blocked for being links: the web app renders non-allow-listed links as plain text.
 */
export const LINK_ALLOWLIST = [
  "robinhoodchain.blockscout.com",
  "docs.chain.link",
  "data.chain.link",
];

const SCAM_PATTERNS: { re: RegExp; why: string }[] = [
  { re: /\b(seed|recovery|secret|mnemonic)\s*(phrase|words?|key)\b/i, why: "Never share or ask for a seed phrase." },
  { re: /\bprivate\s*key\b/i, why: "Never share or ask for a private key." },
  { re: /\b(12|twelve|24|twenty[\s-]?four)\s*words?\b/i, why: "Never share or ask for a seed phrase." },
  { re: /\bsend\s+(me|us)\b/i, why: "Requests to send funds are blocked." },
  { re: /\b(dm|pm|inbox|message)\s+(me\s+)?(for|to)\b/i, why: "Squawk has no DMs; off-platform solicitations are blocked." },
  { re: /\bdm\s+me\b/i, why: "Squawk has no DMs; off-platform solicitations are blocked." },
  { re: /\b(validate|verify|sync|rectify|restore)\s+(your\s+)?wallet\b/i, why: "Wallet 'validation' requests are a known drainer pattern." },
  { re: /\bconnect\s+(your\s+)?wallet\s+(at|on|to|here)\b/i, why: "Wallet-connect lures are blocked." },
  { re: /\bclaim\s+(your\s+)?(free\s+)?(airdrop|reward|tokens?)\b/i, why: "Airdrop-claim lures are blocked." },
  { re: /\b(official\s+)?(support|admin)\s+(team\s+)?(will|can)\s+(help|contact|dm)\b/i, why: "Squawk staff never DM you." },
  { re: /\bdouble\s+your\s+(money|eth|btc|crypto)\b/i, why: "Doubling schemes are blocked." },
  { re: /\b(wa\.me|t\.me\/\+|telegram\.me|discord\.gg)\//i, why: "Off-platform invite links are blocked." },
];

// Domains associated with wallet drainers / lures (pattern-based; deliberately generic).
const DRAINER_DOMAIN = /\b[a-z0-9-]*(airdrop|claim|wallet-?connect|walletsync|dapp-?fix|rectif|validate|metamask-?support|rewards?-?claim)[a-z0-9-]*\.(com|net|org|io|xyz|app|site|live|online|top|info|pro|vip)\b/i;

export type ModerationResult = { ok: true; body: string } | { ok: false; code: string; message: string };

export function moderate(raw: unknown): ModerationResult {
  if (typeof raw !== "string") return { ok: false, code: "bad-body", message: "Message must be text." };
  // strip control chars except newline, collapse excessive whitespace
  const body = raw.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length === 0) return { ok: false, code: "empty", message: "Message is empty." };
  if (body.length > 500) return { ok: false, code: "too-long", message: "Keep it under 500 characters." };
  if (DRAINER_DOMAIN.test(body)) return { ok: false, code: "blocked", message: "That link matches a known scam pattern." };
  for (const p of SCAM_PATTERNS) if (p.re.test(body)) return { ok: false, code: "blocked", message: p.why };
  if (/0x[0-9a-f]{64}\b/i.test(body)) return { ok: false, code: "blocked", message: "Messages that look like private keys are blocked." };
  return { ok: true, body };
}

export function isAllowedLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && LINK_ALLOWLIST.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}
