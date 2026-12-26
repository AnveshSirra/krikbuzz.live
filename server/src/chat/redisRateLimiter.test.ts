import { describe, expect, it, vi } from "vitest";
import { RedisRateLimiter } from "./rateLimiter.js";

class FakeRedisCounter {
  public calls: Array<{ script: string; key: string; windowMs: string }> = [];
  public fail = false;
  public counts = new Map<string, number>();

  async eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> {
    this.calls.push({ script, key: options.keys[0]!, windowMs: options.arguments[0]! });
    if (this.fail) throw new Error("redis unavailable");
    const key = options.keys[0]!;
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return [count, 10_000 - count];
  }
}

describe("RedisRateLimiter", () => {
  it("enforces limit using redis counter and returns 429-style result", async () => {
    const redis = new FakeRedisCounter();
    const limiter = new RedisRateLimiter(redis, { maximumMessages: 2, windowMs: 10_000, prefix: "t:" });

    expect(await limiter.consume("u1", "m1")).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(await limiter.consume("u1", "m1")).toEqual({ allowed: true, retryAfterMs: 0 });
    const blocked = await limiter.consume("u1", "m1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(redis.calls[0]?.key).toBe("t:m1:u1");
  });

  it("falls back to in-memory limiter when redis fails and does not log secrets", async () => {
    const redis = new FakeRedisCounter();
    redis.fail = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const limiter = new RedisRateLimiter(redis, { maximumMessages: 1, windowMs: 10_000 });

    const first = await limiter.consume("u1", "m1");
    const second = await limiter.consume("u1", "m1");
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(false); // in-memory fallback enforced
    const joined = warn.mock.calls.map((c) => JSON.stringify(c)).join(" ");
    expect(joined).not.toContain("redis://");
    expect(joined).not.toContain("password");
    warn.mockRestore();
  });
});
