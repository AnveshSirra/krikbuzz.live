import type {
  BallDelivery,
  CommentaryPatch,
  ChatMessage,
  ParsedStreamEvent,
  Scorecard,
} from "../types/match";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function parseChatMessage(value: unknown): ChatMessage | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.matchId !== "string" ||
    typeof value.userId !== "string" ||
    typeof value.userName !== "string" ||
    typeof value.body !== "string" ||
    typeof value.createdAt !== "string"
  ) {
    return null;
  }
  return {
    id: value.id as string,
    matchId: value.matchId as string,
    userId: value.userId as string,
    userName: value.userName as string,
    body: value.body as string,
    createdAt: value.createdAt as string,
  };
}

function parseScorecard(value: unknown): Scorecard | null {
  if (!isRecord(value)) return null;

  const runs = asFiniteNumber(value.runs);
  const wickets = asFiniteNumber(value.wickets);
  if (runs === null || wickets === null) {
    return null;
  }

  const legalBalls = asFiniteNumber(value.legalBalls ?? value.legal_balls);
  const overs = asNonEmptyString(value.overs);
  const runRate = asFiniteNumber(value.runRate ?? value.run_rate);
  const innings = asFiniteNumber(value.innings);

  return {
    runs: Math.max(0, Math.trunc(runs)),
    wickets: Math.max(0, Math.trunc(wickets)),
    ...(legalBalls !== null ? { legalBalls: Math.max(0, Math.trunc(legalBalls)) } : {}),
    ...(overs !== null ? { overs } : {}),
    ...(runRate !== null ? { runRate: Math.max(0, runRate) } : {}),
    ...(innings !== null ? { innings: Math.trunc(innings) } : {}),
  };
}

export function getDeliveryKey(ball: Omit<BallDelivery, "key" | "commentaryUpdated">): string {
  if (ball.seq !== null && Number.isFinite(ball.seq)) {
    return `seq:${ball.seq}`;
  }
  if (ball.id) {
    return `id:${ball.match_id}:${ball.id}`;
  }
  return [
    "fb",
    ball.match_id,
    ball.innings,
    ball.over_number,
    ball.ball_in_over,
    ball.runs_off_bat,
    ball.extras,
    ball.is_legal ? "1" : "0",
    ball.wicket_type ?? "",
    ball.dismissed_player ?? "",
    ball.striker ?? "",
    ball.bowler ?? "",
    ball.created_at ?? "",
  ].join("|");
}

function looksLikeBall(payload: Record<string, unknown>): boolean {
  if (payload.type === "ball" || payload.type === "delivery") {
    return true;
  }
  if (typeof payload.type === "string" && payload.type !== "ball") {
    return false;
  }
  return (
    "over_number" in payload ||
    "ball_in_over" in payload ||
    "runs_off_bat" in payload ||
    ("over" in payload && "ball" in payload && ("runs" in payload || "striker" in payload))
  );
}

function parseBallRecord(
  payload: Record<string, unknown>,
  defaultMatchId: string,
): { ball: BallDelivery; scorecard: Scorecard | null } | null {
  const overNumber = asFiniteNumber(payload.over_number ?? payload.over);
  const ballInOver = asFiniteNumber(payload.ball_in_over ?? payload.ball);
  if (overNumber === null || ballInOver === null) {
    return null;
  }

  const players = isRecord(payload.players) ? payload.players : null;
  const seq = asFiniteNumber(payload.seq);
  const innings = asFiniteNumber(payload.innings);
  const runsOffBatRaw = asFiniteNumber(payload.runs_off_bat);
  const extrasRaw = asFiniteNumber(payload.extras) ?? 0;
  const totalRunsRaw = asFiniteNumber(payload.runs);
  const runsOffBat =
    runsOffBatRaw !== null
      ? Math.max(0, Math.trunc(runsOffBatRaw))
      : totalRunsRaw !== null
        ? Math.max(0, Math.trunc(totalRunsRaw - extrasRaw))
        : 0;
  const extras = Math.max(0, Math.trunc(extrasRaw));

  const scorecard =
    parseScorecard(payload.scorecard) ?? parseScorecard(payload.score);

  const partial: Omit<BallDelivery, "key" | "commentaryUpdated"> = {
    id: asNonEmptyString(payload.id),
    seq: seq !== null ? Math.trunc(seq) : null,
    match_id: asNonEmptyString(payload.match_id ?? payload.matchId) ?? defaultMatchId,
    innings: innings !== null ? Math.max(1, Math.trunc(innings)) : (scorecard?.innings ?? 1),
    over_number: Math.max(0, Math.trunc(overNumber)),
    ball_in_over: Math.max(0, Math.trunc(ballInOver)),
    runs_off_bat: runsOffBat,
    extras,
    is_legal: asBoolean(payload.is_legal ?? payload.legality, true),
    wicket_type: asNonEmptyString(payload.wicket_type ?? payload.wicket),
    dismissed_player: asNonEmptyString(payload.dismissed_player ?? payload.dismissedPlayer),
    striker: asNonEmptyString(payload.striker ?? players?.striker),
    non_striker: asNonEmptyString(payload.non_striker ?? players?.non_striker),
    bowler: asNonEmptyString(payload.bowler ?? players?.bowler),
    commentary: asNonEmptyString(payload.commentary),
    created_at: asNonEmptyString(payload.created_at ?? payload.createdAt),
    scorecard,
  };

  return {
    ball: {
      ...partial,
      key: getDeliveryKey(partial),
      commentaryUpdated: false,
    },
    scorecard,
  };
}

export function parseStreamFrame(
  raw: string,
  defaultMatchId = "demo",
): ParsedStreamEvent | null {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed)) {
    return null;
  }

  const type = typeof parsed.type === "string" ? parsed.type : undefined;

  if (type === "replay:complete") {
    return { kind: "replayComplete" };
  }

  if (type === "commentary") {
    const commentary = asNonEmptyString(parsed.commentary);
    if (!commentary) {
      return null;
    }
    const seq = asFiniteNumber(parsed.seq);
    const id = asNonEmptyString(parsed.id);
    if (seq === null && id === null) {
      return null;
    }
    const patch: CommentaryPatch = {
      match_id: asNonEmptyString(parsed.match_id ?? parsed.matchId),
      seq: seq !== null ? Math.trunc(seq) : null,
      id,
      commentary,
    };
    return { kind: "commentary", patch };
  }

  if (type === "chat:message") {
    const message = parseChatMessage(parsed.message);
    return message ? { kind: "chatMessage", message } : null;
  }

  if (type === "chat:deleted") {
    if (typeof parsed.matchId !== "string" || typeof parsed.messageId !== "string") {
      return null;
    }
    return { kind: "chatDeleted", matchId: parsed.matchId, messageId: parsed.messageId };
  }

  if (type === "leaderboard") {
    return { kind: "leaderboard" };
  }

  if (type === "ping" || type === "pong") {
    return { kind: "ignored" };
  }

  if (looksLikeBall(parsed)) {
    const ballResult = parseBallRecord(parsed, defaultMatchId);
    if (!ballResult) {
      return null;
    }
    return {
      kind: "ball",
      ball: ballResult.ball,
      scorecard: ballResult.scorecard,
    };
  }

  const nestedScorecard =
    parseScorecard(parsed.scorecard) ??
    parseScorecard(parsed.scoreboard) ??
    parseScorecard(parsed.summary) ??
    parseScorecard(parsed.score);
  if (nestedScorecard) {
    return {
      kind: "scorecard",
      scorecard: nestedScorecard,
      matchId: asNonEmptyString(parsed.match_id ?? parsed.matchId),
    };
  }

  const topLevelScorecard = parseScorecard(parsed);
  if (topLevelScorecard) {
    return {
      kind: "scorecard",
      scorecard: topLevelScorecard,
      matchId: asNonEmptyString(parsed.match_id ?? parsed.matchId),
    };
  }

  return null;
}

export function compareDeliveriesNewestFirst(a: BallDelivery, b: BallDelivery): number {
  if (a.seq !== null && b.seq !== null && a.seq !== b.seq) {
    return b.seq - a.seq;
  }
  if (a.innings !== b.innings) {
    return b.innings - a.innings;
  }
  if (a.over_number !== b.over_number) {
    return b.over_number - a.over_number;
  }
  if (a.ball_in_over !== b.ball_in_over) {
    return b.ball_in_over - a.ball_in_over;
  }
  if (a.created_at && b.created_at && a.created_at !== b.created_at) {
    return b.created_at.localeCompare(a.created_at);
  }
  return 0;
}

export function mergeDelivery(
  current: readonly BallDelivery[],
  incoming: BallDelivery,
  maxItems = 300,
): { deliveries: BallDelivery[]; inserted: boolean } {
  const existingIndex = current.findIndex(
    (item) =>
      item.key === incoming.key ||
      (incoming.id !== null && item.id !== null && item.id === incoming.id),
  );

  if (existingIndex !== -1) {
    const existing = current[existingIndex]!;
    const merged: BallDelivery = {
      ...existing,
      ...incoming,
      commentary: incoming.commentary ?? existing.commentary,
      commentaryUpdated: existing.commentaryUpdated,
      scorecard: incoming.scorecard ?? existing.scorecard,
    };
    const next = current.slice();
    next[existingIndex] = merged;
    return { deliveries: next, inserted: false };
  }

  const next = [...current, incoming].sort(compareDeliveriesNewestFirst);
  if (next.length > maxItems) {
    next.length = maxItems;
  }
  return { deliveries: next, inserted: true };
}

export function applyCommentaryPatch(
  current: readonly BallDelivery[],
  patch: CommentaryPatch,
): BallDelivery[] {
  const index = current.findIndex(
    (item) =>
      (patch.id !== null && item.id !== null && item.id === patch.id) ||
      (patch.seq !== null && item.seq !== null && item.seq === patch.seq),
  );
  if (index === -1) {
    return current as BallDelivery[];
  }
  const existing = current[index]!;
  if (existing.commentary === patch.commentary && existing.commentaryUpdated) {
    return current as BallDelivery[];
  }
  const next = current.slice();
  next[index] = {
    ...existing,
    commentary: patch.commentary,
    commentaryUpdated: true,
  };
  return next;
}

export function getCurrentOverBalls(deliveries: readonly BallDelivery[]): {
  innings: number;
  overNumber: number;
  balls: BallDelivery[];
} | null {
  const latest = deliveries[0];
  if (!latest) return null;

  const balls = deliveries
    .filter((d) => d.innings === latest.innings && d.over_number === latest.over_number)
    .sort((a, b) => {
      if (a.seq !== null && b.seq !== null && a.seq !== b.seq) {
        return a.seq - b.seq;
      }
      if (a.ball_in_over !== b.ball_in_over) {
        return a.ball_in_over - b.ball_in_over;
      }
      return (a.created_at ?? "").localeCompare(b.created_at ?? "");
    });

  return {
    innings: latest.innings,
    overNumber: latest.over_number,
    balls,
  };
}

export type BallChipTone = "dot" | "run" | "four" | "six" | "extra" | "wicket";

export function getBallChipMeta(ball: BallDelivery): { label: string; tone: BallChipTone; title: string } {
  const totalRuns = ball.runs_off_bat + ball.extras;

  if (ball.wicket_type) {
    return {
      label: "W",
      tone: "wicket",
      title: `Wicket (${ball.wicket_type})${ball.dismissed_player ? ` — ${ball.dismissed_player}` : ""}`,
    };
  }

  if (!ball.is_legal || ball.extras > 0) {
    const commentaryLower = (ball.commentary ?? "").toLowerCase();
    let prefix = "E";
    let kind = "Extra";
    if (commentaryLower.includes("wide")) {
      prefix = "Wd";
      kind = "Wide";
    } else if (commentaryLower.includes("no ball") || commentaryLower.includes("no-ball")) {
      prefix = "Nb";
      kind = "No ball";
    } else if (commentaryLower.includes("leg bye") || commentaryLower.includes("leg-bye")) {
      prefix = "Lb";
      kind = "Leg bye";
    } else if (commentaryLower.includes("bye")) {
      prefix = "B";
      kind = "Bye";
    }
    const label = totalRuns > 1 ? `${totalRuns}${prefix}` : prefix;
    return {
      label,
      tone: "extra",
      title: `${kind} (${totalRuns} run${totalRuns === 1 ? "" : "s"})`,
    };
  }

  if (ball.runs_off_bat === 6) {
    return { label: "6", tone: "six", title: "Six runs" };
  }
  if (ball.runs_off_bat === 4) {
    return { label: "4", tone: "four", title: "Four runs" };
  }
  if (ball.runs_off_bat === 0) {
    return { label: "0", tone: "dot", title: "Dot ball" };
  }
  return {
    label: String(totalRuns),
    tone: "run",
    title: `${totalRuns} run${totalRuns === 1 ? "" : "s"}`,
  };
}

export function formatDeliveryOverBall(ball: BallDelivery): string {
  return `${ball.over_number}.${ball.ball_in_over}`;
}
