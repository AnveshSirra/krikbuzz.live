import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { getRealtimeTransport } from "./redisTransport.js";

export interface PublicChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  body: string;
  createdAt: string;
}

export type ChatEvent =
  | { type: "chat:message"; message: PublicChatMessage }
  | { type: "chat:deleted"; matchId: string; messageId: string };

type ChatListener = (matchId: string, publicMatchId: string, event: ChatEvent) => void;
const listeners = new Set<ChatListener>();
const subscribedMatchChannels = new Set<string>();
const transportUnsubscribers = new Map<string, () => void>();

function channelForMatch(matchId: string): string {
  return matchId.toLowerCase();
}

export function ensureChatMatchSubscription(matchId: string): void {
  const channel = channelForMatch(matchId);
  if (subscribedMatchChannels.has(channel)) return;
  const transport = getRealtimeTransport();
  if (!transport.enabled) return;
  subscribedMatchChannels.add(channel);
  const unsubscribe = transport.subscribe<{ matchId: string; publicMatchId: string; event: ChatEvent }>(
    channel,
    "chat",
    (message) => emitChatEvent(message.matchId, message.publicMatchId, message.event),
  );
  transportUnsubscribers.set(channel, unsubscribe);
}

function emitChatEvent(matchId: string, publicMatchId: string, event: ChatEvent): void {
  for (const listener of listeners) {
    try {
      listener(matchId, publicMatchId, event);
    } catch (error) {
      console.error("Failed to publish a chat event to a listener.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
    }
  }
}

function publishChatEvent(matchId: string, publicMatchId: string, event: ChatEvent): void {
  emitChatEvent(matchId, publicMatchId, event);
  const transport = getRealtimeTransport();
  if (transport.enabled) {
    ensureChatMatchSubscription(matchId);
    transport.publish(channelForMatch(matchId), "chat", { matchId, publicMatchId, event });
  }
}

export function publishChatMessage(matchId: string, message: PublicChatMessage): void {
  publishChatEvent(matchId, message.matchId, { type: "chat:message", message });
}

export function publishChatDeleted(
  matchId: string,
  publicMatchId: string,
  messageId: string,
): void {
  publishChatEvent(matchId, publicMatchId, {
    type: "chat:deleted",
    matchId: publicMatchId,
    messageId,
  });
}

export function subscribeToChatEvents(listener: ChatListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetChatTransportState(): void {
  for (const unsubscribe of transportUnsubscribers.values()) {
    unsubscribe();
  }
  transportUnsubscribers.clear();
  subscribedMatchChannels.clear();
}
