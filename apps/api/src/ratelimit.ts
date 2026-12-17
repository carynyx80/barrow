/** In-memory token buckets (single process). */
interface Bucket { tokens: number; at: number }

export class TokenBucket {
  private buckets = new Map<string, Bucket>();
  constructor(private ratePerSec: number, private burst: number) {
    setInterval(() => this.gc(), 60_000).unref();
  }
  take(key: string, cost = 1): boolean {
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.burst, at: now };
    b.tokens = Math.min(this.burst, b.tokens + ((now - b.at) / 1000) * this.ratePerSec);
    b.at = now;
    if (b.tokens < cost) {
      this.buckets.set(key, b);
      return false;
    }
    b.tokens -= cost;
    this.buckets.set(key, b);
    return true;
  }
  private gc() {
    const now = Date.now();
    for (const [k, b] of this.buckets) if (now - b.at > 3_600_000) this.buckets.delete(k);
  }
}

/** Fixed window counter (e.g. 20 per hour). */
export class WindowLimit {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {
    setInterval(() => this.gc(), 60_000).unref();
  }
  take(key: string): { ok: boolean; retryAfterSec: number } {
    const now = Date.now();
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (arr.length >= this.max) {
      this.hits.set(key, arr);
      return { ok: false, retryAfterSec: Math.ceil((arr[0] + this.windowMs - now) / 1000) };
    }
    arr.push(now);
    this.hits.set(key, arr);
    return { ok: true, retryAfterSec: 0 };
  }
  private gc() {
    const now = Date.now();
    for (const [k, arr] of this.hits) {
      const keep = arr.filter((t) => now - t < this.windowMs);
      if (keep.length === 0) this.hits.delete(k);
      else this.hits.set(k, keep);
    }
  }
}
