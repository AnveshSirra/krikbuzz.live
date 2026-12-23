import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";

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

function publishChatEvent(matchId: string, publicMatchId: string, event: ChatEvent): void {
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
