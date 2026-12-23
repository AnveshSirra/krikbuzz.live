interface RateLimitOptions {
  maximumMessages?: number;
  windowMs?: number;
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export class ChatRateLimiter {
  private readonly timestampsByKey = new Map<string, number[]>();
  private readonly maximumMessages: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options: RateLimitOptions = {}) {
    this.maximumMessages = options.maximumMessages ?? 5;
    this.windowMs = options.windowMs ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  consume(userId: string, matchId: string): RateLimitResult {
    const now = this.now();
    const key = `${matchId}:${userId}`;
    const recent = (this.timestampsByKey.get(key) ?? [])
      .filter((timestamp) => timestamp > now - this.windowMs);

    if (recent.length >= this.maximumMessages) {
      this.timestampsByKey.set(key, recent);
      return {
        allowed: false,
        retryAfterMs: Math.max(1, recent[0]! + this.windowMs - now),
      };
    }

    recent.push(now);
    this.timestampsByKey.set(key, recent);
    if (this.timestampsByKey.size > 10_000) {
      for (const [entryKey, timestamps] of this.timestampsByKey) {
        if (timestamps.every((timestamp) => timestamp <= now - this.windowMs)) {
          this.timestampsByKey.delete(entryKey);
        }
      }
    }
    return { allowed: true, retryAfterMs: 0 };
  }

  reset(): void {
    this.timestampsByKey.clear();
  }
}
