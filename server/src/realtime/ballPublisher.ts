import type { Scorecard } from "../scorecard.js";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { getRealtimeTransport } from "./redisTransport.js";

export interface PersistedBall {
  id: string;
  seq: number;
  match_id: string;
  innings: number;
  over_number: number;
  ball_in_over: number;
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  striker: string | null;
  non_striker: string | null;
  bowler: string | null;
  commentary: string | null;
  created_at: Date | string;
}

export interface BallEvent extends Omit<PersistedBall, "created_at"> {
  type: "ball";
  created_at: string;
  over: number;
  ball: number;
  runs: number;
  legality: boolean;
  wicket: string | null;
  players: {
    striker: string | null;
    non_striker: string | null;
    bowler: string | null;
  };
  scorecard: Scorecard;
}

export interface CommittedBall {
  matchId: string;
  publicMatchId: string;
  seq: number;
  frame: string;
  event: BallEvent;
}

type BallListener = (ball: CommittedBall) => void;
const listeners = new Set<BallListener>();
export interface LeaderboardUpdate {
  type: "leaderboard";
  leaderboard: unknown[];
}
type LeaderboardListener = (matchId: string, publicMatchId: string, update: LeaderboardUpdate) => void;
const leaderboardListeners = new Set<LeaderboardListener>();

export interface CommentaryUpdate {
  type: "commentary";
  match_id: string;
  seq: number;
  id: string;
  commentary: string;
}
type CommentaryListener = (matchId: string, publicMatchId: string, update: CommentaryUpdate) => void;
const commentaryListeners = new Set<CommentaryListener>();
const subscribedMatchChannels = new Set<string>();
const transportUnsubscribers = new Map<string, () => void>();

function channelForMatch(matchId: string): string {
  return matchId.toLowerCase();
}

export function ensureMatchEventSubscription(matchId: string): void {
  const channel = channelForMatch(matchId);
  if (subscribedMatchChannels.has(channel)) return;
  const transport = getRealtimeTransport();
  if (!transport.enabled) return;
  subscribedMatchChannels.add(channel);
  const unsubs = [
    transport.subscribe<CommittedBall>(channel, "ball", (ball) => {
      emitCommittedBall(ball);
    }),
    transport.subscribe<{ matchId: string; publicMatchId: string; update: LeaderboardUpdate }>(
      channel,
      "leaderboard",
      (message) => emitLeaderboard(message.matchId, message.publicMatchId, message.update),
    ),
    transport.subscribe<{ matchId: string; publicMatchId: string; update: CommentaryUpdate }>(
      channel,
      "commentary",
      (message) => emitCommentary(message.matchId, message.publicMatchId, message.update),
    ),
  ];
  transportUnsubscribers.set(channel, () => unsubs.forEach((u) => u()));
}

function emitCommittedBall(ball: CommittedBall): void {
  for (const listener of listeners) {
    try {
      listener(ball);
    } catch (error) {
      console.error("Failed to publish a committed ball to a listener.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
    }
  }
}

function emitLeaderboard(matchId: string, publicMatchId: string, update: LeaderboardUpdate): void {
  for (const listener of leaderboardListeners) {
    try {
      listener(matchId, publicMatchId, update);
    } catch (error) {
      console.error("Failed to publish a leaderboard update.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
    }
  }
}

function emitCommentary(matchId: string, publicMatchId: string, update: CommentaryUpdate): void {
  for (const listener of commentaryListeners) {
    try {
      listener(matchId, publicMatchId, update);
    } catch (error) {
      console.error("Failed to publish a commentary update.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
    }
  }
}

export function serializeBallEvent(ball: PersistedBall, scorecard: Scorecard): BallEvent {
  const createdAt = ball.created_at instanceof Date
    ? ball.created_at.toISOString()
    : new Date(ball.created_at).toISOString();

  return {
    type: "ball",
    ...ball,
    created_at: createdAt,
    over: ball.over_number,
    ball: ball.ball_in_over,
    runs: ball.runs_off_bat + ball.extras,
    legality: ball.is_legal,
    wicket: ball.wicket_type,
    players: {
      striker: ball.striker,
      non_striker: ball.non_striker,
      bowler: ball.bowler,
    },
    scorecard,
  };
}

export function publishCommittedBall(
  matchId: string,
  ball: PersistedBall,
  scorecard: Scorecard,
): void {
  const event = serializeBallEvent(ball, scorecard);
  const committedBall: CommittedBall = {
    matchId,
    publicMatchId: event.match_id,
    seq: event.seq,
    frame: JSON.stringify(event),
    event,
  };

  emitCommittedBall(committedBall);
  const transport = getRealtimeTransport();
  if (transport.enabled) {
    ensureMatchEventSubscription(matchId);
    transport.publish(channelForMatch(matchId), "ball", committedBall);
  }
}

export function subscribeToCommittedBalls(listener: BallListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishLeaderboardUpdate(
  matchId: string,
  publicMatchId: string,
  leaderboard: unknown[],
): void {
  const update: LeaderboardUpdate = { type: "leaderboard", leaderboard };
  emitLeaderboard(matchId, publicMatchId, update);
  const transport = getRealtimeTransport();
  if (transport.enabled) {
    ensureMatchEventSubscription(matchId);
    transport.publish(channelForMatch(matchId), "leaderboard", { matchId, publicMatchId, update });
  }
}

export function subscribeToLeaderboardUpdates(listener: LeaderboardListener): () => void {
  leaderboardListeners.add(listener);
  return () => leaderboardListeners.delete(listener);
}

export function publishCommentaryUpdate(
  matchId: string,
  publicMatchId: string,
  update: Omit<CommentaryUpdate, "type">,
): void {
  const payload: CommentaryUpdate = {
    type: "commentary",
    match_id: update.match_id,
    seq: update.seq,
    id: update.id,
    commentary: update.commentary,
  };
  emitCommentary(matchId, publicMatchId, payload);
  const transport = getRealtimeTransport();
  if (transport.enabled) {
    ensureMatchEventSubscription(matchId);
    transport.publish(channelForMatch(matchId), "commentary", { matchId, publicMatchId, update: payload });
  }
}

export function subscribeToCommentaryUpdates(listener: CommentaryListener): () => void {
  commentaryListeners.add(listener);
  return () => commentaryListeners.delete(listener);
}

export function resetMatchEventTransportState(): void {
  for (const unsubscribe of transportUnsubscribers.values()) {
    unsubscribe();
  }
  transportUnsubscribers.clear();
  subscribedMatchChannels.clear();
}
