import { randomUUID } from "node:crypto";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";

export type RedisLike = {
  publish(channel: string, message: string): Promise<unknown> | unknown;
  subscribe(channel: string, listener: (message: string) => void): Promise<unknown> | unknown;
  unsubscribe?(channel: string): Promise<unknown> | unknown;
  duplicate?(): RedisLike;
  connect?(): Promise<unknown>;
  quit?(): Promise<unknown>;
  disconnect?(): void;
  isOpen?: boolean;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
};

export interface RealtimeEnvelope<T = unknown> {
  origin: string;
  kind: "ball" | "leaderboard" | "commentary" | "chat";
  payload: T;
}

export interface RealtimeTransport {
  readonly enabled: boolean;
  readonly originId: string;
  publish<T>(channel: string, kind: RealtimeEnvelope<T>["kind"], payload: T): void;
  subscribe<T>(
    channel: string,
    kind: RealtimeEnvelope<T>["kind"],
    handler: (payload: T) => void,
  ): () => void;
  close(): Promise<void>;
}

class NoopTransport implements RealtimeTransport {
  readonly enabled = false;
  readonly originId = "local";

  publish(): void {}

  subscribe(): () => void {
    return () => undefined;
  }

  async close(): Promise<void> {}
}

export const noopRealtimeTransport: RealtimeTransport = new NoopTransport();

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

function isEnvelope(value: unknown): value is RealtimeEnvelope {
  return typeof value === "object" && value !== null
    && typeof (value as { origin?: unknown }).origin === "string"
    && typeof (value as { kind?: unknown }).kind === "string"
    && "payload" in (value as Record<string, unknown>);
}

export function createRedisRealtimeTransport(options: {
  publisher: RedisLike;
  subscriber: RedisLike;
  originId?: string;
  channelPrefix?: string;
  onError?: (context: string, error: unknown) => void;
}): RealtimeTransport {
  const originId = options.originId ?? randomUUID();
  const channelPrefix = options.channelPrefix ?? "krikbuzz:match:";
  const onError = options.onError ?? ((context: string, error: unknown) => {
    console.error(context, {
      code: getErrorCode(error) ?? "unknown",
      message: getSafeErrorMessage(error),
    });
  });
  const handlersByChannel = new Map<string, Set<(message: string) => void>>();
  const subscribedChannels = new Set<string>();
  let closed = false;

  const dispatch = (channel: string, message: string): void => {
    const handlers = handlersByChannel.get(channel);
    if (!handlers) return;
    for (const handler of handlers) {
      try {
        handler(message);
      } catch (error) {
        onError("Redis realtime handler failed.", error);
      }
    }
  };

  options.subscriber.on?.("error", (error) => {
    if (!closed) onError("Redis subscriber error.", error);
  });
  options.publisher.on?.("error", (error) => {
    if (!closed) onError("Redis publisher error.", error);
  });

  return {
    enabled: true,
    originId,

    publish<T>(channel: string, kind: RealtimeEnvelope<T>["kind"], payload: T): void {
      if (closed) return;
      const envelope: RealtimeEnvelope<T> = { origin: originId, kind, payload };
      const fullChannel = `${channelPrefix}${channel}`;
      void Promise.resolve(options.publisher.publish(fullChannel, JSON.stringify(envelope))).catch((error: unknown) => {
        onError("Redis publish failed.", error);
      });
    },

    subscribe<T>(channel: string, kind: RealtimeEnvelope<T>["kind"], handler: (payload: T) => void): () => void {
      const fullChannel = `${channelPrefix}${channel}`;
      const wrapped = (message: string): void => {
        const parsed = safeJsonParse(message);
        if (!isEnvelope(parsed) || parsed.origin === originId || parsed.kind !== kind) {
          return;
        }
        handler(parsed.payload as T);
      };

      let handlers = handlersByChannel.get(fullChannel);
      if (!handlers) {
        handlers = new Set();
        handlersByChannel.set(fullChannel, handlers);
      }
      handlers.add(wrapped);

      if (!subscribedChannels.has(fullChannel)) {
        subscribedChannels.add(fullChannel);
        void Promise.resolve(options.subscriber.subscribe(fullChannel, (message: string) => {
          dispatch(fullChannel, message);
        })).catch((error: unknown) => {
          subscribedChannels.delete(fullChannel);
          handlers?.delete(wrapped);
          onError("Redis subscribe failed.", error);
        });
      }

      return () => {
        const current = handlersByChannel.get(fullChannel);
        current?.delete(wrapped);
        if (current && current.size === 0) {
          handlersByChannel.delete(fullChannel);
          subscribedChannels.delete(fullChannel);
          void Promise.resolve(options.subscriber.unsubscribe?.(fullChannel)).catch((error: unknown) => {
            onError("Redis unsubscribe failed.", error);
          });
        }
      };
    },

    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      handlersByChannel.clear();
      const closers: Array<Promise<void>> = [];
      for (const client of [options.subscriber, options.publisher]) {
        if (typeof client.quit === "function") {
          closers.push(Promise.resolve(client.quit()).then(() => undefined).catch((error: unknown) => {
            onError("Redis close failed.", error);
          }));
        } else if (typeof client.disconnect === "function") {
          try { client.disconnect(); } catch (error) { onError("Redis close failed.", error); }
        }
      }
      await Promise.all(closers);
    },
  };
}

let activeTransport: RealtimeTransport = noopRealtimeTransport;

export function getRealtimeTransport(): RealtimeTransport {
  return activeTransport;
}

export function setRealtimeTransport(transport: RealtimeTransport): void {
  activeTransport = transport;
}
