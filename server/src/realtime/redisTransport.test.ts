import { describe, expect, it, vi } from "vitest";
import { createRedisRealtimeTransport, type RedisLike } from "./redisTransport.js";

type Handler = (message: string) => void;

class FakeRedisClient implements RedisLike {
  public published: Array<{ channel: string; message: string }> = [];
  private handlers = new Map<string, Set<Handler>>();
  public failPublish = false;
  public closed = false;

  async publish(channel: string, message: string): Promise<number> {
    if (this.failPublish) throw new Error("publish failed");
    this.published.push({ channel, message });
    for (const handler of this.handlers.get(channel) ?? []) {
      handler(message);
    }
    return 1;
  }

  async subscribe(channel: string, listener: Handler): Promise<void> {
    const set = this.handlers.get(channel) ?? new Set<Handler>();
    set.add(listener);
    this.handlers.set(channel, set);
  }

  async unsubscribe(channel: string): Promise<void> {
    this.handlers.delete(channel);
  }

  async quit(): Promise<void> {
    this.closed = true;
  }

  emit(channel: string, message: string): void {
    for (const handler of this.handlers.get(channel) ?? []) handler(message);
  }
}

describe("createRedisRealtimeTransport", () => {
  it("fans out subscribed messages and ignores own origin", async () => {
    const pubA = new FakeRedisClient();
    const subA = new FakeRedisClient();
    const pubB = new FakeRedisClient();
    const subB = new FakeRedisClient();
    const a = createRedisRealtimeTransport({ publisher: pubA, subscriber: subA, originId: "a" });
    const b = createRedisRealtimeTransport({ publisher: pubB, subscriber: subB, originId: "b" });

    const receivedA: unknown[] = [];
    const receivedB: unknown[] = [];
    b.subscribe("demo", "ball", (payload) => receivedB.push(payload));
    a.subscribe("demo", "ball", (payload) => receivedA.push(payload));

    // simulate redis delivering A's publish to B's subscriber (not A's)
    const envelope = JSON.stringify({ origin: "a", kind: "ball", payload: { seq: 1 } });
    subB.emit("krikbuzz:match:demo", envelope);
    subA.emit("krikbuzz:match:demo", envelope);

    expect(receivedB).toEqual([{ seq: 1 }]);
    expect(receivedA).toEqual([]); // own origin ignored
    await a.close();
    await b.close();
  });

  it("does not leak redis url in logs on publish failure", async () => {
    const pub = new FakeRedisClient();
    pub.failPublish = true;
    const sub = new FakeRedisClient();
    const errors: unknown[][] = [];
    const t = createRedisRealtimeTransport({
      publisher: pub,
      subscriber: sub,
      originId: "a",
      onError: (...args) => errors.push(args),
    });
    t.publish("demo", "chat", { hi: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(errors.length).toBe(1);
    expect(JSON.stringify(errors)).not.toContain("redis://");
    await t.close();
  });
});
