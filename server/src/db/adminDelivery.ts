import { pool } from "./pool.js";
import { HttpError } from "../http/errors.js";
import { computeScorecard, type Delivery } from "../scorecard.js";
import { scheduleBallCommentary } from "../ai/commentary.js";
import { publishCommittedBall, type PersistedBall } from "../realtime/ballPublisher.js";
import { withMatchSerialization } from "../realtime/matchSerialization.js";
import { publishLeaderboardUpdate } from "../realtime/ballPublisher.js";
import { loadLeaderboard, scorePredictionsAfterDelivery } from "../predictions.js";

interface MatchIdentity {
  id: string;
  slug: string;
  status: string;
  current_innings: number;
  overs_limit: number;
  score: Record<string, unknown>;
}

interface DeliveryRow extends PersistedBall {
  innings: number;
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  wicket_type: string | null;
}

export interface AdminDeliveryInput {
  overNumber: number;
  ballInOver: number;
  runsOffBat: number;
  extras: number;
  isLegal: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  commentary: string | null;
}

export async function insertAdminDelivery(
  slug: string,
  input: AdminDeliveryInput,
): Promise<PersistedBall> {
  const identityResult = await pool.query<{ id: string }>(
    "SELECT id FROM matches WHERE slug = $1",
    [slug],
  );
  const matchId = identityResult.rows[0]?.id;
  if (!matchId) {
    throw new HttpError(404, "Match not found.");
  }

  return withMatchSerialization(matchId, async () => {
    const client = await pool.connect();
    let committed = false;

    try {
      await client.query("BEGIN");
      const matchResult = await client.query<MatchIdentity>(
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

      const deliveryResult = await client.query<DeliveryRow>(
        `INSERT INTO deliveries
           (match_id, innings, over_number, ball_in_over, runs_off_bat, extras, is_legal,
            wicket_type, dismissed_player, striker, non_striker, bowler, commentary)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id, seq, match_id, innings, over_number, ball_in_over, runs_off_bat,
                   extras, is_legal, wicket_type, dismissed_player, striker, non_striker,
                   bowler, commentary, created_at`,
        [
          match.id,
          match.current_innings,
          input.overNumber,
          input.ballInOver,
          input.runsOffBat,
          input.extras,
          input.isLegal,
          input.wicketType,
          input.dismissedPlayer,
          input.striker,
          input.nonStriker,
          input.bowler,
          input.commentary,
        ],
      );
      const delivery = deliveryResult.rows[0];
      if (!delivery) {
        throw new Error("Delivery creation did not return the created delivery.");
      }

      const inningsResult = await client.query<DeliveryRow>(
        `SELECT id, seq, match_id, innings, over_number, ball_in_over,
                runs_off_bat, extras, is_legal, wicket_type, dismissed_player,
                striker, non_striker, bowler, commentary, created_at
         FROM deliveries
         WHERE match_id = $1 AND innings = $2
         ORDER BY seq`,
        [match.id, match.current_innings],
      );
      const scorecard = computeScorecard(inningsResult.rows.map((row): Delivery => ({
        runs_bat: row.runs_off_bat,
        runs_extras: row.extras,
        is_legal: row.is_legal,
        is_wicket: row.wicket_type !== null,
      })));
      const score = {
        ...match.score,
        innings: match.current_innings,
        ...scorecard,
      };
      const isInningsComplete =
        scorecard.legalBalls >= match.overs_limit * 6 || scorecard.wickets >= 10;
      await client.query(
        `UPDATE matches
         SET status = $3, score = $2::jsonb, updated_at = now()
         WHERE id = $1`,
        [match.id, JSON.stringify(score), isInningsComplete ? "completed" : "live"],
      );
      const leaderboardChanged = await scorePredictionsAfterDelivery(
        client,
        match.id,
        match.current_innings,
        delivery.over_number,
        isInningsComplete,
      );
      await client.query("COMMIT");
      committed = true;

      const publicDelivery = {
        ...delivery,
        match_id: match.slug === "demo" ? "demo" : match.id,
      };
      publishCommittedBall(match.id, publicDelivery, scorecard);
      if (input.commentary == null) {
        scheduleBallCommentary(match.id, publicDelivery.match_id, publicDelivery);
      }
      if (leaderboardChanged) {
        publishLeaderboardUpdate(match.id, publicDelivery.match_id, await loadLeaderboard(match.id));
      }
      return publicDelivery;
    } catch (error) {
      if (!committed) {
        await client.query("ROLLBACK");
      }
      throw error;
    } finally {
      client.release();
    }
  });
}
