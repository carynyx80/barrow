# Barrow — Privacy Policy

> **DRAFT FOR COUNSEL — NOT REVIEWED, NOT IN FORCE.** Describes what the code is designed to collect, for counsel to
> check against GDPR, UK GDPR and Nigeria's NDPA/NDPR. Items in brackets are open.

## What is public by design
Blockchain transactions — your wallet address, your Barrow account address, your trades, calls, copies and fades — are
public on Robinhood Chain and cannot be deleted by anyone. Barrow's leaderboards and Gang pages show on-chain data.

## What Barrow stores off-chain
- **Account:** wallet address (from sign-in with your wallet), display name and avatar you choose, Gang memberships.
- **Chat:** messages you post in Gangs, with timestamps; moderation actions.
- **Voice (stage 2+):** audio you send for voice orders is processed to text by a speech provider [provider and its
  retention terms — V17]. Barrow keeps the transcript and the resulting order ticket, [not the audio — confirm].
- **AI panel:** the market data sent to the AI provider is numbers from verified sources; your messages are not sent
  unless you ask the assistant something [provider retention — V17].
- **Agents (stage 3):** session-key scopes and limits; for hosted keys, a key handle in a key-management service (the
  key itself never leaves it).
- **Operational logs:** IP address and request metadata for security and rate limiting, kept [N days].
- **Location:** country derived from IP, used only to apply the geofence.

## What Barrow does not do
- No selling of personal data. No advertising trackers [confirm against the shipped bundle].
- Barrow never asks for your seed phrase or private key, and never DMs you first.

## Your choices
- Delete my data: in /settings [confirm the feature is shipped before publishing] you can delete your off-chain profile, chat history and voice transcripts. On-chain data
  cannot be deleted.
- Access / correction / portability requests: [contact — counsel].

## Processors
Hosting (Railway), database and cache (Railway Postgres / Redis), speech-to-text and LLM providers (V17), key-management
service (V19), live-video provider (V16, stage 2). [Data-processing agreements and transfer mechanisms — counsel.]

## Contact
[Controller identity and contact — counsel.]
