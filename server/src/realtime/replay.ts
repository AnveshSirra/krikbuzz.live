import { pool } from "../db/pool.js";
import { scorecardFromTotals } from "../scorecard.js";
import { serializeBallEvent, type BallEvent, type PersistedBall } from "./ballPublisher.js";

interface ReplayRow {
  target_id: string;
  target_slug: string;
  ball: PersistedBall | null;
  score_runs: number | null;
  score_wickets: number | null;
  score_legal_balls: number | null;
}

export interface MatchReplay {
  matchId: string;
  slug: string;
  balls: BallEvent[];
}

export async function loadMatchReplay(
  matchIdentifier: string,
  since: number,
): Promise<MatchReplay | null> {
  const result = await pool.query<ReplayRow>(
    `WITH target_match AS (
       SELECT id, slug
       FROM matches
       WHERE slug = $1 OR id::text = $1
       ORDER BY (id::text = $1) DESC
       LIMIT 1
     ),
     baseline AS (
       SELECT d.innings,
              COALESCE(SUM(d.runs_off_bat + d.extras), 0)::int AS runs,
              COUNT(*) FILTER (WHERE d.wicket_type IS NOT NULL)::int AS wickets,
              COUNT(*) FILTER (WHERE d.is_legal)::int AS legal_balls
       FROM deliveries d
       JOIN target_match m ON m.id = d.match_id
       WHERE d.seq <= $2
       GROUP BY d.innings
     ),
     replay AS (
       SELECT d.*,
              (SUM(d.runs_off_bat + d.extras) OVER delivery_window)::int AS replay_runs,
              (COUNT(*) FILTER (WHERE d.wicket_type IS NOT NULL)
                OVER delivery_window)::int AS replay_wickets,
              (COUNT(*) FILTER (WHERE d.is_legal)
                OVER delivery_window)::int AS replay_legal_balls
       FROM deliveries d
       JOIN target_match m ON m.id = d.match_id
       WHERE d.seq > $2
       WINDOW delivery_window AS (
         PARTITION BY d.innings
         ORDER BY d.seq
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       )
     )
     SELECT m.id AS target_id,
            m.slug AS target_slug,
            CASE WHEN r.seq IS NULL THEN NULL ELSE jsonb_build_object(
              'id', r.id,
              'seq', r.seq,
              'match_id', r.match_id,
              'innings', r.innings,
              'over_number', r.over_number,
              'ball_in_over', r.ball_in_over,
              'runs_off_bat', r.runs_off_bat,
              'extras', r.extras,
              'is_legal', r.is_legal,
              'wicket_type', r.wicket_type,
              'dismissed_player', r.dismissed_player,
              'striker', r.striker,
              'non_striker', r.non_striker,
              'bowler', r.bowler,
              'commentary', r.commentary,
              'created_at', r.created_at
            ) END AS ball,
            CASE WHEN r.seq IS NULL THEN NULL
                 ELSE COALESCE(b.runs, 0) + r.replay_runs END AS score_runs,
            CASE WHEN r.seq IS NULL THEN NULL
                 ELSE COALESCE(b.wickets, 0) + r.replay_wickets END AS score_wickets,
            CASE WHEN r.seq IS NULL THEN NULL
                 ELSE COALESCE(b.legal_balls, 0) + r.replay_legal_balls END AS score_legal_balls
     FROM target_match m
     LEFT JOIN replay r ON TRUE
     LEFT JOIN baseline b ON b.innings = r.innings
     ORDER BY r.seq ASC NULLS LAST`,
    [matchIdentifier, since],
  );
  const match = result.rows[0];
  if (!match) {
    return null;
  }

  const publicMatchId = match.target_slug === "demo" ? "demo" : match.target_id;
  const balls = result.rows.flatMap((row) => {
    if (!row.ball) {
      return [];
    }

    return [
      serializeBallEvent(
        { ...row.ball, match_id: publicMatchId },
        scorecardFromTotals(
          row.score_runs ?? 0,
          row.score_wickets ?? 0,
          row.score_legal_balls ?? 0,
        ),
      ),
    ];
  });

  return {
    matchId: match.target_id,
    slug: match.target_slug,
    balls,
  };
}
