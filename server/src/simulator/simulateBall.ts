import { randomInt } from "node:crypto";
import { pool } from "../db/pool.js";
import { HttpError } from "../http/errors.js";
import { computeScorecard, type Scorecard } from "../scorecard.js";

interface MatchRow {
  id: string;
  slug: string;
  status: string;
  score: Record<string, unknown>;
}

interface BallRow {
  id: string;
  seq: number;
  match_id: string;
  over_number: number;
  ball_in_over: number;
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  commentary: string;
  created_at: Date;
}

interface PreviousBall {
  over_number: number;
  ball_in_over: number;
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

interface BallOutcome {
  runsOffBat: number;
  extras: number;
  isLegal: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary: string;
}

function createOutcome(): BallOutcome {
  const extraRoll = randomInt(100);

  if (extraRoll < 7) {
    return {
      runsOffBat: 0,
      extras: 1,
      isLegal: false,
      wicketType: null,
      dismissedPlayer: null,
      commentary: "Wide.",
    };
  }

  if (extraRoll < 10) {
    return {
      runsOffBat: 0,
      extras: 1,
      isLegal: false,
      wicketType: null,
      dismissedPlayer: null,
      commentary: "No ball.",
    };
  }

  const runsOffBat = [0, 1, 1, 2, 3, 4, 6][randomInt(7)];
  const isWicket = randomInt(100) < 4;

  return {
    runsOffBat,
    extras: 0,
    isLegal: true,
    wicketType: isWicket ? "bowled" : null,
    dismissedPlayer: isWicket ? "Demo Batter" : null,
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

export async function simulateMatchBall(matchIdentifier: string): Promise<SimulationResult> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const matchResult = await client.query<MatchRow>(
      `SELECT id, slug, status, score
       FROM matches
       WHERE id::text = $1 OR slug = $1
       ORDER BY (id::text = $1) DESC
       LIMIT 1
       FOR UPDATE`,
      [matchIdentifier],
    );
    const match = matchResult.rows[0];

    if (!match) {
      throw new HttpError(404, "Match not found.");
    }

    if (match.status === "completed" || match.status === "abandoned") {
      throw new HttpError(409, "A completed or abandoned match cannot be simulated.");
    }

    const previousResult = await client.query<PreviousBall>(
      `SELECT over_number, ball_in_over
       FROM deliveries
       WHERE match_id = $1
       ORDER BY seq DESC
       LIMIT 1`,
      [match.id],
    );
    const previousBall = previousResult.rows[0];
    let overNumber = previousBall?.over_number ?? 1;
    let ballInOver = 1;

    if (previousBall) {
      const legalCountResult = await client.query<{ legal_balls: number }>(
        `SELECT count(*)::int AS legal_balls
         FROM deliveries
         WHERE match_id = $1 AND over_number = $2 AND is_legal = TRUE`,
        [match.id, previousBall.over_number],
      );
      const legalBallsInOver = legalCountResult.rows[0]?.legal_balls ?? 0;

      if (legalBallsInOver >= 6) {
        overNumber += 1;
      } else {
        ballInOver = previousBall.ball_in_over + 1;
      }
    }

    if (overNumber > 32_767 || ballInOver > 32_767) {
      throw new HttpError(409, "The match has reached the supported delivery limit.");
    }

    const outcome = createOutcome();
    const ballResult = await client.query<BallRow>(
      `INSERT INTO deliveries
         (match_id, over_number, ball_in_over, runs_off_bat, extras, is_legal,
          wicket_type, dismissed_player, commentary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, seq, match_id, over_number, ball_in_over, runs_off_bat,
                 extras, is_legal, wicket_type, dismissed_player, commentary, created_at`,
      [
        match.id,
        overNumber,
        ballInOver,
        outcome.runsOffBat,
        outcome.extras,
        outcome.isLegal,
        outcome.wicketType,
        outcome.dismissedPlayer,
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
       WHERE match_id = $1
       ORDER BY seq`,
      [match.id],
    );
    const scorecard = toScorecard(scoringResult.rows);
    const score = { ...match.score, ...scorecard };

    await client.query(
      `UPDATE matches
       SET status = 'live', score = $2::jsonb, updated_at = now()
       WHERE id = $1`,
      [match.id, JSON.stringify(score)],
    );
    await client.query("COMMIT");

    return { ball, scorecard };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
