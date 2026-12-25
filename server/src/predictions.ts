import type { Pool, PoolClient } from "pg";
import { getErrorCode, HttpError } from "./http/errors.js";
import { withMatchSerialization } from "./realtime/matchSerialization.js";

type PredictionDatabase = Pick<Pool, "query" | "connect">;

export type PredictionBucket = "0-5" | "6-10" | "11+";

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
}

interface MatchPredictionState {
  id: string;
  slug: string;
  status: string;
  current_innings: number;
  overs_limit: number;
}

interface DeliveryState {
  over_number: number;
  ball_in_over: number;
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  wicket_type: string | null;
}

const buckets = new Set<PredictionBucket>(["0-5", "6-10", "11+"]);

export function isPredictionBucket(value: unknown): value is PredictionBucket {
  return typeof value === "string" && buckets.has(value as PredictionBucket);
}

export function bucketForRuns(runs: number): number {
  if (runs <= 5) return 0;
  if (runs <= 10) return 1;
  return 2;
}

export function pointsForPredictedBucketAndRuns(
  predictedBucket: PredictionBucket,
  actualRuns: number,
): number {
  const predictedIndex = predictedBucket === "0-5" ? 0 : predictedBucket === "6-10" ? 1 : 2;
  const distance = Math.abs(bucketForRuns(actualRuns) - predictedIndex);
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

async function getDefaultPool(): Promise<PredictionDatabase> {
  return (await import("./db/pool.js")).pool;
}

async function resolveMatch(
  database: PredictionDatabase,
  matchIdentifier: string,
): Promise<{ id: string; slug: string } | undefined> {
  const result = await database.query<{ id: string; slug: string }>(
    `SELECT id, slug
     FROM matches
     WHERE id::text = $1 OR slug = $1
     ORDER BY (id::text = $1) DESC
     LIMIT 1`,
    [matchIdentifier],
  );
  return result.rows[0];
}

export async function submitPrediction(
  matchIdentifier: string,
  userId: string,
  innings: number,
  over: number,
  bucket: PredictionBucket,
  database?: PredictionDatabase,
): Promise<void> {
  const db = database ?? await getDefaultPool();
  const match = await resolveMatch(db, matchIdentifier);
  if (!match) throw new HttpError(404, "Match not found.");

  await withMatchSerialization(match.id, async () => {
    const client = await db.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      const matchResult = await client.query<MatchPredictionState>(
        `SELECT id, slug, status, current_innings, overs_limit
         FROM matches
         WHERE id = $1
         FOR UPDATE`,
        [match.id],
      );
      const state = matchResult.rows[0];
      if (!state) throw new HttpError(404, "Match not found.");

      let targetInnings = state.current_innings;
      const currentInningsResult = await client.query<DeliveryState>(
        `SELECT innings, over_number, ball_in_over, runs_off_bat, extras, is_legal, wicket_type
         FROM deliveries
         WHERE match_id = $1 AND innings = $2
         ORDER BY seq`,
        [match.id, state.current_innings],
      );
      const startedOvers = currentInningsResult.rows.map((delivery) => delivery.over_number);
      const highestStartedOver = startedOvers.length > 0 ? Math.max(...startedOvers) : 0;
      const inningsEnded = state.status === "completed" || state.status === "abandoned";
      const lastOverStarted = highestStartedOver >= state.overs_limit;

      if (inningsEnded || lastOverStarted) {
        if (state.slug !== "demo") throw new HttpError(409, "The innings has ended.");
        targetInnings = state.current_innings + 1;
      }

      const targetOver = targetInnings === state.current_innings
        ? highestStartedOver + 1
        : 1;

      if (innings !== targetInnings || over !== targetOver) {
        throw new HttpError(409, "Predictions are only accepted for the next unstarted over.");
      }

      if (targetOver > state.overs_limit) {
        throw new HttpError(409, "Predictions are only accepted for the next unstarted over.");
      }

      try {
        await client.query(
          `INSERT INTO predictions (match_id, user_id, innings, over, bucket)
           VALUES ($1, $2, $3, $4, $5)`,
          [match.id, userId, targetInnings, targetOver, bucket],
        );
      } catch (error) {
        if (getErrorCode(error) === "23505") {
          throw new HttpError(409, "A prediction for this over already exists.");
        }
        throw error;
      }
      await client.query("COMMIT");
      committed = true;
    } catch (error) {
      if (!committed) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}

export async function scorePredictionsAfterDelivery(
  client: PoolClient,
  matchId: string,
  innings: number,
  over: number,
  inningsEnded: boolean,
): Promise<boolean> {
  const deliveries = await client.query<DeliveryState>(
    `SELECT over_number, ball_in_over, runs_off_bat, extras, is_legal, wicket_type
     FROM deliveries
     WHERE match_id = $1 AND innings = $2 AND over_number = $3
     ORDER BY seq`,
    [matchId, innings, over],
  );
  const deliveryRows = deliveries?.rows ?? [];

  const legalBalls = deliveryRows.filter((delivery) => delivery.is_legal).length;
  const shouldScore = legalBalls >= 6 || inningsEnded;
  let changed = false;

  if (shouldScore) {
    const actualRuns = deliveryRows.reduce(
      (total, delivery) => total + delivery.runs_off_bat + delivery.extras,
      0,
    );
    const predictions = await client.query<{ id: string; bucket: PredictionBucket }>(
      `SELECT id, bucket
       FROM predictions
       WHERE match_id = $1 AND innings = $2 AND over = $3
         AND points_awarded IS NULL
       FOR UPDATE`,
      [matchId, innings, over],
    );

    for (const prediction of predictions?.rows ?? []) {
      const points = pointsForPredictedBucketAndRuns(prediction.bucket, actualRuns);
      await client.query(
        `UPDATE predictions SET points_awarded = $2
         WHERE id = $1 AND points_awarded IS NULL`,
        [prediction.id, points],
      );
      changed = true;
    }
  }

  if (inningsEnded) {
    const voidResult = await client.query(
      `UPDATE predictions
       SET points_awarded = 0
       WHERE match_id = $1 AND innings = $2
         AND over <> $3 AND points_awarded IS NULL`,
      [matchId, innings, over],
    );
    if ((voidResult?.rowCount ?? 0) > 0) changed = true;
  }

  return changed;
}

export async function voidUnstartedPredictions(
  client: PoolClient,
  matchId: string,
  innings: number,
): Promise<boolean> {
  const result = await client.query(
    `UPDATE predictions
     SET points_awarded = 0
     WHERE match_id = $1 AND innings = $2
       AND points_awarded IS NULL
       AND NOT EXISTS (
         SELECT 1
         FROM deliveries d
         WHERE d.match_id = predictions.match_id
           AND d.innings = predictions.innings
           AND d.over_number = predictions.over
       )`,
    [matchId, innings],
  );
  return (result?.rowCount ?? 0) > 0;
}

export async function loadLeaderboard(
  matchId: string,
  database?: PredictionDatabase,
): Promise<LeaderboardEntry[]> {
  const db = database ?? await getDefaultPool();
  const result = await db.query<{
    user_id: string;
    name: string;
    points: number;
    predictions: number;
  }>(
    `SELECT u.id AS user_id, u.name,
            COALESCE(SUM(COALESCE(p.points_awarded, 0)), 0)::int AS points,
            COUNT(p.id)::int AS predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY points DESC, u.name ASC`,
    [matchId],
  );

  return result.rows.map((row, index) => ({
    rank: index + 1,
    userId: row.user_id,
    name: row.name,
    points: row.points,
    predictions: row.predictions,
  }));
}
