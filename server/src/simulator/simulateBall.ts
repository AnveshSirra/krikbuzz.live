import { randomInt } from "node:crypto";
import { pool } from "../db/pool.js";
import { HttpError } from "../http/errors.js";
import { computeScorecard, type Scorecard } from "../scorecard.js";
import { scheduleBallCommentary } from "../ai/commentary.js";
import { publishCommittedBall } from "../realtime/ballPublisher.js";
import { publishLeaderboardUpdate } from "../realtime/ballPublisher.js";
import { withMatchSerialization } from "../realtime/matchSerialization.js";
import {
  loadLeaderboard,
  scorePredictionsAfterDelivery,
} from "../predictions.js";
import {
  getNextDeliveryPlayers,
  type DeliveryPlayerHistory,
} from "./players.js";

interface MatchRow {
  id: string;
  slug: string;
  status: string;
  current_innings: number;
  overs_limit: number;
  score: Record<string, unknown>;
}

interface BallRow {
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
  commentary: string;
  created_at: Date;
}

interface ScoringBall {
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  wicket_type: string | null;
}

export interface SimulationResult {
  ball: BallRow;
  scorecard: Scorecard;
}

export interface BallOutcome {
  runsOffBat: number;
  extras: number;
  isLegal: boolean;
  wicketType: string | null;
  commentary: string;
}

export function createOutcome(randomInteger: (maximum: number) => number = randomInt): BallOutcome {
  const extraRoll = randomInteger(100);

  if (extraRoll < 7) {
    return {
      runsOffBat: 0,
      extras: 1,
      isLegal: false,
      wicketType: null,
      commentary: "Wide.",
    };
  }

  if (extraRoll < 10) {
    return {
      runsOffBat: 0,
      extras: 1,
      isLegal: false,
      wicketType: null,
      commentary: "No ball.",
    };
  }

  const runsOffBat = [0, 1, 1, 2, 3, 4, 6][randomInteger(7)] ?? 0;
  const isWicket = randomInteger(100) < 4;

  return {
    runsOffBat: isWicket ? 0 : runsOffBat,
    extras: 0,
    isLegal: true,
    wicketType: isWicket ? "bowled" : null,
    commentary: isWicket ? "Bowled! A wicket falls." : `Played for ${runsOffBat}.`,
  };
}

function toScorecard(deliveries: readonly ScoringBall[]): Scorecard {
  return computeScorecard(
    deliveries.map((delivery) => ({
      runs_bat: delivery.runs_off_bat,
      runs_extras: delivery.extras,
      is_legal: delivery.is_legal,
      is_wicket: delivery.wicket_type !== null,
    })),
  );
}

export async function simulateMatchBall(
  matchIdentifier: string,
  randomInteger: (maximum: number) => number = randomInt,
): Promise<SimulationResult> {
  const identityResult = await pool.query<{ id: string }>(
    `SELECT id
     FROM matches
     WHERE id::text = $1 OR slug = $1
     ORDER BY (id::text = $1) DESC
     LIMIT 1`,
    [matchIdentifier],
  );
  const matchId = identityResult.rows[0]?.id;
  if (!matchId) {
    throw new HttpError(404, "Match not found.");
  }

  return withMatchSerialization(matchId, () => simulateMatchBallById(matchId, randomInteger));
}

async function simulateMatchBallById(
  matchId: string,
  randomInteger: (maximum: number) => number,
): Promise<SimulationResult> {
  const client = await pool.connect();
  let committed = false;

  try {
    await client.query("BEGIN");

    const matchResult = await client.query<MatchRow>(
      `SELECT id, slug, status, current_innings, overs_limit, score
       FROM matches
       WHERE id = $1
       FOR UPDATE`,
      [matchId],
    );
    const match = matchResult.rows[0];

    if (!match) {
      throw new HttpError(404, "Match not found.");
    }

    let innings = match.current_innings;
    let startingNewInnings = false;
    let leaderboardChanged = false;

    if (match.status === "completed" || match.status === "abandoned") {
      if (match.slug !== "demo") {
        throw new HttpError(409, "A completed or abandoned match cannot be simulated.");
      }

      if (innings >= 2_147_483_647) {
        throw new HttpError(409, "The demo match has reached the supported innings limit.");
      }

      innings += 1;
      startingNewInnings = true;
      await client.query(
        `UPDATE matches
         SET current_innings = $2, status = 'live', score = '{}'::jsonb, updated_at = now()
         WHERE id = $1`,
        [match.id, innings],
      );
    }

    const historyResult = await client.query<DeliveryPlayerHistory>(
      `SELECT over_number, ball_in_over, runs_off_bat, is_legal, wicket_type,
              dismissed_player, striker, non_striker, bowler
       FROM deliveries
       WHERE match_id = $1 AND innings = $2
       ORDER BY seq`,
      [match.id, innings],
    );
    const assignment = getNextDeliveryPlayers(historyResult.rows, innings);

    if (assignment.overNumber > 32_767 || assignment.ballInOver > 32_767) {
      throw new HttpError(409, "The match has reached the supported delivery limit.");
    }

    const outcome = createOutcome(randomInteger);
    const dismissedPlayer = outcome.wicketType === null ? null : assignment.striker;
    const ballResult = await client.query<BallRow>(
      `INSERT INTO deliveries
         (match_id, innings, over_number, ball_in_over, runs_off_bat, extras, is_legal,
          wicket_type, dismissed_player, striker, non_striker, bowler, commentary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id, seq, match_id, innings, over_number, ball_in_over, runs_off_bat,
                 extras, is_legal, wicket_type, dismissed_player, striker, non_striker,
                 bowler, commentary, created_at`,
      [
        match.id,
        innings,
        assignment.overNumber,
        assignment.ballInOver,
        outcome.runsOffBat,
        outcome.extras,
        outcome.isLegal,
        outcome.wicketType,
        dismissedPlayer,
        assignment.striker,
        assignment.nonStriker,
        assignment.bowler,
        outcome.commentary,
      ],
    );
    const ball = ballResult.rows[0];

    if (!ball) {
      throw new Error("Simulation did not return the inserted ball.");
    }

    const scoringResult = await client.query<ScoringBall>(
      `SELECT runs_off_bat, extras, is_legal, wicket_type
       FROM deliveries
       WHERE match_id = $1 AND innings = $2
       ORDER BY seq`,
      [match.id, innings],
    );
    const scorecard = toScorecard(scoringResult.rows);
    const score = {
      ...(startingNewInnings ? {} : match.score),
      innings,
      ...scorecard,
    };
    const isInningsComplete =
      scorecard.legalBalls >= match.overs_limit * 6 || scorecard.wickets >= 10;

    await client.query(
      `UPDATE matches
       SET status = $3, current_innings = $2, score = $4::jsonb, updated_at = now()
       WHERE id = $1`,
      [match.id, innings, isInningsComplete ? "completed" : "live", JSON.stringify(score)],
    );
    leaderboardChanged = await scorePredictionsAfterDelivery(
      client,
      match.id,
      innings,
      ball.over_number,
      isInningsComplete,
    ) || leaderboardChanged;
    await client.query("COMMIT");
    committed = true;

    const publicBall = {
      ...ball,
      match_id: match.slug === "demo" ? "demo" : match.id,
    };
    publishCommittedBall(match.id, publicBall, scorecard);
    scheduleBallCommentary(match.id, publicBall.match_id, publicBall);
    if (leaderboardChanged) {
      publishLeaderboardUpdate(match.id, publicBall.match_id, await loadLeaderboard(match.id));
    }

    return {
      ball: publicBall,
      scorecard,
    };
  } catch (error) {
    if (!committed) {
      await client.query("ROLLBACK");
    }
    throw error;
  } finally {
    client.release();
  }
}
