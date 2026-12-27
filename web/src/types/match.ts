export type ConnectionStatus = "connecting" | "live" | "reconnecting" | "closed";

export interface Scorecard {
  runs: number;
  wickets: number;
  legalBalls?: number;
  overs?: string;
  runRate?: number;
  innings?: number;
}

export interface BallDelivery {
  key: string;
  id: string | null;
  seq: number | null;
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
  commentaryUpdated: boolean;
  created_at: string | null;
  scorecard: Scorecard | null;
}

export interface CommentaryPatch {
  match_id: string | null;
  seq: number | null;
  id: string | null;
  commentary: string;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  body: string;
  createdAt: string;
}

export type ParsedStreamEvent =
  | { kind: "ball"; ball: BallDelivery; scorecard: Scorecard | null }
  | { kind: "commentary"; patch: CommentaryPatch }
  | { kind: "chatMessage"; message: ChatMessage }
  | { kind: "chatDeleted"; matchId: string; messageId: string }
  | { kind: "leaderboard" }
  | { kind: "scorecard"; scorecard: Scorecard; matchId: string | null }
  | { kind: "replayComplete" }
  | { kind: "ignored" };

export interface StreamConfig {
  wsBaseUrl: string;
  matchId: string;
  initialSince: number;
}
