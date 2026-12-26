import { ensureChatMatchSubscription } from "./chatPublisher.js";
import { ensureMatchEventSubscription } from "./ballPublisher.js";

export function ensureMatchRealtimeSubscriptions(matchId: string): void {
  ensureMatchEventSubscription(matchId);
  ensureChatMatchSubscription(matchId);
}
