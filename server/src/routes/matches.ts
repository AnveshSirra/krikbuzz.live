import { Router } from "express";
import { authenticate, requireRole } from "../auth/middleware.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../http/errors.js";

interface MatchRow {
  id: string;
  slug: string;
  title: string;
  team_a: string;
  team_b: string;
  venue: string;
  status: string;
  score: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface DeliveryRow {
  id: string;
  over_number: number;
  ball_in_over: number;
  runs_off_bat: number;
  extras: number;
  wicket_type: string | null;
  dismissed_player: string | null;
  commentary: string | null;
  created_at: Date;
}

const router = Router();
const matchStatuses = new Set(["scheduled", "live", "completed", "abandoned"]);
const smallintMaximum = 32_767;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRequestBody(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new HttpError(400, "A JSON request body is required.");
  }

  return value;
}

function getRequiredString(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number,
): string {
  const value = body[key];

  if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > maximumLength) {
    throw new HttpError(400, `${key} must be a non-empty string of at most ${maximumLength} characters.`);
  }

  return value.trim();
}

function getOptionalString(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number,
): string | null {
  const value = body[key];

  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string" || value.trim().length > maximumLength) {
    throw new HttpError(400, `${key} must be a string of at most ${maximumLength} characters.`);
  }

  return value.trim() || null;
}

function getInteger(
  body: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
  defaultValue?: number,
): number {
  const value = body[key] ?? defaultValue;

  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new HttpError(400, `${key} must be an integer between ${minimum} and ${maximum}.`);
  }

  return value;
}

function getSlug(value: string): string {
  const slug = value.trim().toLowerCase();

  if (slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new HttpError(400, "slug must contain lowercase letters, numbers, and single hyphens.");
  }

  return slug;
}

function getStatus(value: unknown): string {
  const status = value ?? "scheduled";

  if (typeof status !== "string" || !matchStatuses.has(status)) {
    throw new HttpError(400, "status must be scheduled, live, completed, or abandoned.");
  }

  return status;
}

function getScore(value: unknown): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }

  if (!isRecord(value)) {
    throw new HttpError(400, "score must be a JSON object.");
  }

  return value;
}

function publicMatch(match: MatchRow) {
  return {
    id: match.id,
    slug: match.slug,
    title: match.title,
    teamA: match.team_a,
    teamB: match.team_b,
    venue: match.venue,
    status: match.status,
    score: match.score,
    createdAt: match.created_at,
    updatedAt: match.updated_at,
  };
}

router.use(authenticate);

router.get("/matches", async (_request, response) => {
  const result = await pool.query<MatchRow>(
    `SELECT id, slug, title, team_a, team_b, venue, status, score, created_at, updated_at
     FROM matches
     ORDER BY created_at DESC, slug`,
  );

  response.status(200).json({ matches: result.rows.map(publicMatch) });
});

router.get("/matches/:slug", async (request, response) => {
  const result = await pool.query<MatchRow>(
    `SELECT id, slug, title, team_a, team_b, venue, status, score, created_at, updated_at
     FROM matches
     WHERE slug = $1`,
    [request.params.slug],
  );
  const match = result.rows[0];

  if (!match) {
    throw new HttpError(404, "Match not found.");
  }

  response.status(200).json({ match: publicMatch(match) });
});

router.get("/matches/:slug/deliveries", async (request, response) => {
  const matchResult = await pool.query<{ id: string }>(
    "SELECT id FROM matches WHERE slug = $1",
    [request.params.slug],
  );
  const match = matchResult.rows[0];

  if (!match) {
    throw new HttpError(404, "Match not found.");
  }

  const deliveries = await pool.query<DeliveryRow>(
    `SELECT id, over_number, ball_in_over, runs_off_bat, extras, wicket_type,
            dismissed_player, commentary, created_at
     FROM deliveries
     WHERE match_id = $1
     ORDER BY over_number, ball_in_over`,
    [match.id],
  );

  response.status(200).json({ deliveries: deliveries.rows });
});

router.post("/admin/matches", requireRole("admin"), async (request, response) => {
  const body = getRequestBody(request.body);
  const slug = getSlug(getRequiredString(body, "slug", 100));
  const title = getRequiredString(body, "title", 200);
  const teamA = getRequiredString(body, "teamA", 120);
  const teamB = getRequiredString(body, "teamB", 120);
  const venue = getRequiredString(body, "venue", 200);
  const status = getStatus(body.status);
  const score = getScore(body.score);
  const result = await pool.query<MatchRow>(
    `INSERT INTO matches (slug, title, team_a, team_b, venue, status, score)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING id, slug, title, team_a, team_b, venue, status, score, created_at, updated_at`,
    [slug, title, teamA, teamB, venue, status, JSON.stringify(score)],
  );

  response.status(201).json({ match: publicMatch(result.rows[0]) });
});

router.post(
  "/admin/matches/:slug/deliveries",
  requireRole("admin"),
  async (request, response) => {
    const body = getRequestBody(request.body);
    const matchResult = await pool.query<{ id: string }>(
      "SELECT id FROM matches WHERE slug = $1",
      [request.params.slug],
    );
    const match = matchResult.rows[0];

    if (!match) {
      throw new HttpError(404, "Match not found.");
    }

    const overNumber = getInteger(body, "overNumber", 1, smallintMaximum);
    const ballInOver = getInteger(body, "ballInOver", 1, smallintMaximum);
    const runsOffBat = getInteger(body, "runsOffBat", 0, smallintMaximum, 0);
    const extras = getInteger(body, "extras", 0, smallintMaximum, 0);
    const wicketType = getOptionalString(body, "wicketType", 80);
    const dismissedPlayer = getOptionalString(body, "dismissedPlayer", 120);
    const commentary = getOptionalString(body, "commentary", 2_000);
    const result = await pool.query<DeliveryRow>(
      `INSERT INTO deliveries
         (match_id, over_number, ball_in_over, runs_off_bat, extras,
          wicket_type, dismissed_player, commentary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, over_number, ball_in_over, runs_off_bat, extras, wicket_type,
                 dismissed_player, commentary, created_at`,
      [match.id, overNumber, ballInOver, runsOffBat, extras, wicketType, dismissedPlayer, commentary],
    );

    response.status(201).json({ delivery: result.rows[0] });
  },
);

export default router;
