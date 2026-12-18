import { env, log } from "./env";

/** Post to a Discord or Slack incoming webhook (both accept JSON; Discord reads `content`, Slack reads `text`). */
export async function alert(text: string) {
  if (!env.alertWebhook) return;
  const u = new URL(env.alertWebhook);
  const body = u.hostname.includes("slack") ? { text } : { content: text.slice(0, 1900) };
  try {
    const r = await fetch(env.alertWebhook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) log("warn", "alert webhook rejected", { status: r.status });
  } catch (e) {
    log("warn", "alert webhook failed", { err: (e as Error).message });
  }
}
