import { createClient } from "redis";
import { getRedisUrl } from "../config/env.js";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { createRateLimiter, type RateLimiter, type RedisCounterClient } from "../chat/rateLimiter.js";
import {
  createRedisRealtimeTransport,
  noopRealtimeTransport,
  setRealtimeTransport,
  type RealtimeTransport,
  type RedisLike,
} from "./redisTransport.js";
import { resetChatTransportState } from "./chatPublisher.js";
import { resetMatchEventTransportState } from "./ballPublisher.js";

export interface RedisResources {
  enabled: boolean;
  transport: RealtimeTransport;
  chatRateLimiter: RateLimiter;
  askRateLimiter: RateLimiter;
  close(): Promise<void>;
}

function logRedisProblem(context: string, error: unknown): void {
  console.warn(context, {
    code: getErrorCode(error) ?? "unknown",
    message: getSafeErrorMessage(error),
  });
}

export async function initRedisResources(): Promise<RedisResources> {
  const redisUrl = getRedisUrl();
  if (!redisUrl) {
    setRealtimeTransport(noopRealtimeTransport);
    return {
      enabled: false,
      transport: noopRealtimeTransport,
      chatRateLimiter: createRateLimiter(),
      askRateLimiter: createRateLimiter({ maximumMessages: 10, windowMs: 60_000 }),
      async close() {},
    };
  }

  const publisher = createClient({ url: redisUrl });
  const subscriber = publisher.duplicate();
  const counter = publisher.duplicate();
  for (const [name, client] of [["publisher", publisher], ["subscriber", subscriber], ["counter", counter]] as const) {
    client.on("error", (error) => logRedisProblem(`Redis ${name} error.`, error));
  }

  try {
    await Promise.all([publisher.connect(), subscriber.connect(), counter.connect()]);
  } catch (error) {
    logRedisProblem("Redis connection failed; using in-memory fallback.", error);
    for (const client of [publisher, subscriber, counter]) {
      try { if (client.isOpen) await client.quit(); else client.disconnect(); } catch { /* ignore */ }
    }
    setRealtimeTransport(noopRealtimeTransport);
    return {
      enabled: false,
      transport: noopRealtimeTransport,
      chatRateLimiter: createRateLimiter(),
      askRateLimiter: createRateLimiter({ maximumMessages: 10, windowMs: 60_000 }),
      async close() {},
    };
  }

  const transport = createRedisRealtimeTransport({
    publisher: publisher as unknown as RedisLike,
    subscriber: subscriber as unknown as RedisLike,
  });
  setRealtimeTransport(transport);

  return {
    enabled: true,
    transport,
    chatRateLimiter: createRateLimiter({ redisClient: counter as unknown as RedisCounterClient, prefix: "krikbuzz:rl:chat:" }),
    askRateLimiter: createRateLimiter({ redisClient: counter as unknown as RedisCounterClient, maximumMessages: 10, windowMs: 60_000, prefix: "krikbuzz:rl:ask:" }),
    async close() {
      resetChatTransportState();
      resetMatchEventTransportState();
      setRealtimeTransport(noopRealtimeTransport);
      await transport.close();
      try { if (counter.isOpen) await counter.quit(); } catch (error) { logRedisProblem("Redis counter close failed.", error); }
    },
  };
}
