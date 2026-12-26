import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";

interface RateLimitOptions {
  maximumMessages?: number;
  windowMs?: number;
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export interface RateLimiter {
  consume(userId: string, matchId: string): Promise<RateLimitResult> | RateLimitResult;
  reset(): void | Promise<void>;
  close?(): Promise<void>;
}

export type RedisCounterClient = {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
  ping?(): Promise<unknown>;
  quit?(): Promise<unknown>;
  disconnect?(): void;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
};

const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

export class ChatRateLimiter implements RateLimiter {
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

export class RedisRateLimiter implements RateLimiter {
  private readonly fallback: ChatRateLimiter;
  private redisHealthy = true;
  private warned = false;

  constructor(
    private readonly client: RedisCounterClient,
    private readonly options: RateLimitOptions & { prefix?: string } = {},
  ) {
    this.fallback = new ChatRateLimiter(options);
    client.on?.("error", (error) => {
      this.redisHealthy = false;
      this.warnOnce("Redis rate limiter error; using in-memory fallback.", error);
    });
    client.on?.("ready", () => {
      this.redisHealthy = true;
    });
    client.on?.("end", () => {
      this.redisHealthy = false;
    });
  }

  private warnOnce(context: string, error: unknown): void {
    if (this.warned) return;
    this.warned = true;
    console.warn(context, {
      code: getErrorCode(error) ?? "unknown",
      message: getSafeErrorMessage(error),
    });
  }

  async consume(userId: string, matchId: string): Promise<RateLimitResult> {
    const maximumMessages = this.options.maximumMessages ?? 5;
    const windowMs = this.options.windowMs ?? 10_000;
    const prefix = this.options.prefix ?? "krikbuzz:ratelimit:";
    const key = `${prefix}${matchId}:${userId}`;
    try {
      const result = await this.client.eval(RATE_LIMIT_LUA, {
        keys: [key],
        arguments: [String(windowMs)],
      });
      const pair = Array.isArray(result) ? result : [];
      const current = Number(pair[0] ?? 0);
      const ttl = Number(pair[1] ?? windowMs);
      this.redisHealthy = true;
      this.warned = false;
      if (current > maximumMessages) {
        return { allowed: false, retryAfterMs: Math.max(1, ttl > 0 ? ttl : windowMs) };
      }
      return { allowed: true, retryAfterMs: 0 };
    } catch (error) {
      this.redisHealthy = false;
      this.warnOnce("Redis rate limiter unavailable; using in-memory fallback.", error);
      return this.fallback.consume(userId, matchId);
    }
  }

  reset(): void {
    this.fallback.reset();
  }

  async close(): Promise<void> {
    try {
      if (typeof this.client.quit === "function") {
        await this.client.quit();
      } else if (typeof this.client.disconnect === "function") {
        this.client.disconnect();
      }
    } catch (error) {
      console.warn("Redis rate limiter close failed.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
    }
  }
}

export function createRateLimiter(options: {
  redisClient?: RedisCounterClient;
  maximumMessages?: number;
  windowMs?: number;
  now?: () => number;
  prefix?: string;
} = {}): RateLimiter {
  if (options.redisClient) {
    return new RedisRateLimiter(options.redisClient, options);
  }
  return new ChatRateLimiter(options);
}
