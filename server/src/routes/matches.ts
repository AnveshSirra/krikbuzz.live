import { Router } from "express";
import {
  answerMatchQuestion,
  validateAskMatchQuestion,
  type AskMatchResult,
} from "../ai/askMatch.js";
import {
  generateInningsSummary,
  validateInningsParam,
  type InningsSummaryResult,
} from "../ai/inningsSummary.js";
import { authenticate, optionalAuthenticate, requireRole } from "../auth/middleware.js";
import { ChatRateLimiter, type RateLimiter } from "../chat/rateLimiter.js";
import { pool } from "../db/pool.js";
import { insertAdminDelivery } from "../db/adminDelivery.js";
import { HttpError } from "../http/errors.js";
import { parseSince } from "../http/sequence.js";
import { computeScorecard, type Delivery, type Scorecard } from "../scorecard.js";
import { simulateMatchBall, type SimulationResult } from "../simulator/simulateBall.js";
import {
  isPredictionBucket,
  loadLeaderboard,
  submitPrediction,
} from "../predictions.js";

interface MatchRow {
  id: string;
  slug: string;
  title: string;
  team_a: string;
  team_b: string;
  venue: string;
  status: string;
  current_innings: number;
  overs_limit: number;
  score: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface DeliveryRow {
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
  created_at: Date;
}

export type MatchSimulation = (matchIdentifier: string) => Promise<SimulationResult>;
export type MatchQuestionHandler = (
  matchIdentifier: string,
  question: string,
) => Promise<AskMatchResult>;
export type InningsSummaryHandler = (
  matchIdentifier: string,
  innings?: number,
) => Promise<InningsSummaryResult>;

export interface MatchesRouterOptions {
  askMatch?: MatchQuestionHandler;
  askRateLimiter?: RateLimiter;
  inningsSummary?: InningsSummaryHandler;
}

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

function getPathParam(value: string | string[] | undefined, key: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, `${key} path parameter is required.`);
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

function getIsLegal(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }

  if (typeof value !== "boolean") {
    throw new HttpError(400, "isLegal must be a boolean.");
  }

  return value;
}

function toScorecard(deliveries: readonly DeliveryRow[]): Scorecard {
  const scorecardDeliveries: Delivery[] = deliveries.map((delivery) => ({
    runs_bat: delivery.runs_off_bat,
    runs_extras: delivery.extras,
    is_legal: delivery.is_legal,
    is_wicket: delivery.wicket_type !== null,
  }));

  return computeScorecard(scorecardDeliveries);
}

function publicMatch(match: MatchRow, scorecard: Scorecard) {
  return {
    id: match.slug === "demo" ? "demo" : match.id,
    slug: match.slug,
    title: match.title,
    teamA: match.team_a,
    teamB: match.team_b,
    venue: match.venue,
    status: match.status,
    currentInnings: match.current_innings,
    oversLimit: match.overs_limit,
    score: match.score,
    scorecard,
    createdAt: match.created_at,
    updatedAt: match.updated_at,
  };
}

function publicDelivery(delivery: DeliveryRow, matchSlug: string): DeliveryRow {
  return {
    ...delivery,
    match_id: matchSlug === "demo" ? "demo" : delivery.match_id,
  };
}

async function getScorecard(matchId: string, innings: number): Promise<Scorecard> {
  const result = await pool.query<DeliveryRow>(
    `SELECT id, seq, match_id, innings, over_number, ball_in_over, runs_off_bat, extras,
            is_legal, wicket_type, dismissed_player, striker, non_striker, bowler,
            commentary, created_at
     FROM deliveries
     WHERE match_id = $1 AND innings = $2
     ORDER BY seq`,
    [matchId, innings],
  );

  return toScorecard(result.rows);
}

export function createMatchesRouter(
  simulateBall: MatchSimulation = simulateMatchBall,
  options: MatchesRouterOptions = {},
): Router {
  const router = Router();
  const askMatch: MatchQuestionHandler = options.askMatch ?? answerMatchQuestion;
  const askRateLimiter = options.askRateLimiter ?? new ChatRateLimiter({
    maximumMessages: 10,
    windowMs: 60_000,
  });
  const inningsSummary: InningsSummaryHandler = options.inningsSummary ?? generateInningsSummary;

  router.get("/matches", async (_request, response) => {
    const result = await pool.query<MatchRow>(
      `SELECT id, slug, title, team_a, team_b, venue, status, current_innings,
              overs_limit, score, created_at, updated_at
       FROM matches
       ORDER BY created_at DESC, slug`,
    );
    const matchIds = result.rows.map((match) => match.id);
    const deliveries =
      matchIds.length === 0
        ? []
        : (
            await pool.query<DeliveryRow>(
              `SELECT d.id, d.seq, d.match_id, d.innings, d.over_number, d.ball_in_over,
                      d.runs_off_bat, d.extras, d.is_legal, d.wicket_type,
                      d.dismissed_player, d.striker, d.non_striker, d.bowler,
                      d.commentary, d.created_at
               FROM deliveries d
               JOIN matches m ON m.id = d.match_id AND m.current_innings = d.innings
               WHERE d.match_id = ANY($1::uuid[])
               ORDER BY d.seq`,
              [matchIds],
            )
          ).rows;
    const deliveriesByMatch = new Map<string, DeliveryRow[]>();

    for (const delivery of deliveries) {
      const current = deliveriesByMatch.get(delivery.match_id) ?? [];
      current.push(delivery);
      deliveriesByMatch.set(delivery.match_id, current);
    }

    response.status(200).json({
      matches: result.rows.map((match) =>
        publicMatch(match, toScorecard(deliveriesByMatch.get(match.id) ?? [])),
      ),
    });
  });

  router.get("/matches/:id/balls", async (request, response) => {
    const since = parseSince(request.query.since);
    const matchIdentifier = getPathParam(request.params.id, "id");
    const matchResult = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug
       FROM matches
       WHERE id::text = $1 OR slug = $1
       ORDER BY (id::text = $1) DESC
       LIMIT 1`,
      [matchIdentifier],
    );
    const match = matchResult.rows[0];

    if (!match) {
      throw new HttpError(404, "Match not found.");
    }

    const result = await pool.query<DeliveryRow>(
      `SELECT id, seq, match_id, innings, over_number, ball_in_over, runs_off_bat, extras,
              is_legal, wicket_type, dismissed_player, striker, non_striker, bowler,
              commentary, created_at
       FROM deliveries
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [match.id, since],
    );

    response.status(200).json({
      balls: result.rows
        .sort((left, right) => left.seq - right.seq)
        .map((delivery) => publicDelivery(delivery, match.slug)),
    });
  });

  router.post(
    "/matches/:id/predictions",
    authenticate,
    async (request, response) => {
      const matchIdentifier = getPathParam(request.params.id, "id");
      const body = getRequestBody(request.body);
      const innings = getInteger(body, "innings", 1, 2_147_483_647);
      const over = getInteger(body, "over", 1, 32_767);

      if (!isPredictionBucket(body.bucket)) {
        throw new HttpError(400, "bucket must be 0-5, 6-10 or 11+.");
      }

      await submitPrediction(
        matchIdentifier,
        request.authUser!.id,
        innings,
        over,
        body.bucket,
      );
      response.status(201).json({ prediction: { innings, over, bucket: body.bucket } });
    },
  );

  router.get("/matches/:id/leaderboard", async (request, response) => {
    const matchIdentifier = getPathParam(request.params.id, "id");
    const matchResult = await pool.query<{ id: string }>(
      `SELECT id
       FROM matches
       WHERE id::text = $1 OR slug = $1
       ORDER BY (id::text = $1) DESC
       LIMIT 1`,
      [matchIdentifier],
    );
    const match = matchResult.rows[0];
    if (!match) throw new HttpError(404, "Match not found.");

    response.status(200).json({
      leaderboard: await loadLeaderboard(match.id),
    });
  });

  router.post("/matches/:id/ask", optionalAuthenticate, async (request, response) => {
    const matchIdentifier = getPathParam(request.params.id, "id");
    const body = getRequestBody(request.body);
    const question = validateAskMatchQuestion(body.question);

    const clientKey = request.authUser
      ? `user:${request.authUser.id}`
      : `ip:${request.ip || request.socket.remoteAddress || "unknown"}`;
    const rateLimit = await askRateLimiter.consume(clientKey, "ask");
    if (!rateLimit.allowed) {
      response.set("Retry-After", String(Math.max(1, Math.ceil(rateLimit.retryAfterMs / 1_000))));
      response.status(429).json({ error: "Too many questions. Please slow down." });
      return;
    }

    const result = await askMatch(matchIdentifier, question);
    response.status(200).json({ answer: result.answer });
  });

  router.get("/matches/:id/innings-summary", async (request, response) => {
    const matchIdentifier = getPathParam(request.params.id, "id");
    const innings = validateInningsParam(request.query.innings);
    response.status(200).json(await inningsSummary(matchIdentifier, innings));
  });

  router.get("/matches/:slug", async (request, response) => {
    const slug = getPathParam(request.params.slug, "slug");
    const result = await pool.query<MatchRow>(
      `SELECT id, slug, title, team_a, team_b, venue, status, current_innings,
              overs_limit, score, created_at, updated_at
       FROM matches
       WHERE slug = $1 OR id::text = $1
       ORDER BY (id::text = $1) DESC
       LIMIT 1`,
      [slug],
    );
    const match = result.rows[0];

    if (!match) {
      throw new HttpError(404, "Match not found.");
    }

    response.status(200).json({
      match: publicMatch(match, await getScorecard(match.id, match.current_innings)),
    });
  });

  router.get("/matches/:slug/deliveries", async (request, response) => {
    const slug = getPathParam(request.params.slug, "slug");
    const matchResult = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug
       FROM matches
       WHERE slug = $1 OR id::text = $1
       ORDER BY (id::text = $1) DESC
       LIMIT 1`,
      [slug],
    );
    const match = matchResult.rows[0];

    if (!match) {
      throw new HttpError(404, "Match not found.");
    }

    const deliveries = await pool.query<DeliveryRow>(
      `SELECT id, seq, match_id, innings, over_number, ball_in_over, runs_off_bat, extras,
              is_legal, wicket_type, dismissed_player, striker, non_striker, bowler,
              commentary, created_at
       FROM deliveries
       WHERE match_id = $1
       ORDER BY innings, over_number, ball_in_over`,
      [match.id],
    );

    response.status(200).json({
      deliveries: deliveries.rows.map((delivery) => publicDelivery(delivery, match.slug)),
    });
  });

  router.post(
    "/matches/:id/simulate",
    authenticate,
    requireRole("admin"),
    async (request, response) => {
      const result = await simulateBall(getPathParam(request.params.id, "id"));
      response.status(201).json(result);
    },
  );

  router.post("/admin/matches", authenticate, requireRole("admin"), async (request, response) => {
    const body = getRequestBody(request.body);
    const slug = getSlug(getRequiredString(body, "slug", 100));
    const title = getRequiredString(body, "title", 200);
    const teamA = getRequiredString(body, "teamA", 120);
    const teamB = getRequiredString(body, "teamB", 120);
    const venue = getRequiredString(body, "venue", 200);
    const status = getStatus(body.status);
    const score = getScore(body.score);
    const oversLimit = getInteger(body, "oversLimit", 1, smallintMaximum, 20);
    const result = await pool.query<MatchRow>(
      `INSERT INTO matches
         (slug, title, team_a, team_b, venue, status, overs_limit, score)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING id, slug, title, team_a, team_b, venue, status, current_innings,
                 overs_limit, score, created_at, updated_at`,
      [slug, title, teamA, teamB, venue, status, oversLimit, JSON.stringify(score)],
    );
    const match = result.rows[0];

    if (!match) {
      throw new Error("Match creation did not return the created match.");
    }

    response.status(201).json({ match: publicMatch(match, toScorecard([])) });
  });

  router.post(
    "/admin/matches/:slug/deliveries",
    authenticate,
    requireRole("admin"),
    async (request, response) => {
      const body = getRequestBody(request.body);
      const slug = getPathParam(request.params.slug, "slug");
      const overNumber = getInteger(body, "overNumber", 1, smallintMaximum);
      const ballInOver = getInteger(body, "ballInOver", 1, smallintMaximum);
      const runsOffBat = getInteger(body, "runsOffBat", 0, smallintMaximum, 0);
      const extras = getInteger(body, "extras", 0, smallintMaximum, 0);
      const isLegal = getIsLegal(body.isLegal);
      const wicketType = getOptionalString(body, "wicketType", 80);
      const dismissedPlayer = getOptionalString(body, "dismissedPlayer", 120);
      const striker = getOptionalString(body, "striker", 120);
      const nonStriker = getOptionalString(body, "nonStriker", 120);
      const bowler = getOptionalString(body, "bowler", 120);
      const commentary = getOptionalString(body, "commentary", 2_000);
      const delivery = await insertAdminDelivery(slug, {
        overNumber,
        ballInOver,
        runsOffBat,
        extras,
        isLegal,
        wicketType,
        dismissedPlayer,
        striker,
        nonStriker,
        bowler,
        commentary,
      });

      response.status(201).json({ delivery });
    },
  );

  return router;
}

