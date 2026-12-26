import { Router } from "express";
import { authenticate, requireAnyRole } from "../auth/middleware.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../http/errors.js";
import {
  getModerationReason,
  moderateChatMessage,
  type ChatModerator,
} from "../chat/moderation.js";
import { ChatRateLimiter, type RateLimiter } from "../chat/rateLimiter.js";
import {
  publishChatDeleted,
  publishChatMessage,
  type PublicChatMessage,
} from "../realtime/chatPublisher.js";

interface MatchRow {
  id: string;
  slug: string;
}

interface ChatRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  body: string;
  created_at: Date | string;
}

interface UserModerationRow {
  id: string;
  name: string;
  muted_until: Date | string | null;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

function getPathParam(value: string | string[] | undefined, key: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, `${key} path parameter is required.`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRequestBody(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new HttpError(400, "A JSON request body is required.");
  }
  return value;
}

function getChatText(payload: Record<string, unknown>): string {
  const value = payload.text !== undefined ? payload.text : payload.body;
  if (typeof value !== "string") {
    throw new HttpError(400, "text must be a non-empty string of at most 300 characters.");
  }
  const text = value.trim();
  const length = Array.from(text).length;
  if (length < 1 || length > 300) {
    throw new HttpError(400, "text must be a non-empty string of at most 300 characters.");
  }
  return text;
}

function getLimit(value: unknown): number {
  if (value === undefined) {
    return 50;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new HttpError(400, "limit must be an integer between 1 and 100.");
  }
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new HttpError(400, "limit must be an integer between 1 and 100.");
  }
  return limit;
}

function getBefore(value: unknown): { kind: "id" | "timestamp"; value: string } | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new HttpError(400, "before must be an ISO timestamp or message UUID.");
  }
  if (uuidPattern.test(value)) {
    return { kind: "id", value };
  }
  if (!isoTimestampPattern.test(value)) {
    throw new HttpError(400, "before must be an ISO timestamp or message UUID.");
  }
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new HttpError(400, "before must be an ISO timestamp or message UUID.");
  }
  return { kind: "timestamp", value: timestamp.toISOString() };
}

function publicMessage(row: ChatRow, matchSlug: string): PublicChatMessage {
  return {
    id: row.id,
    matchId: matchSlug,
    userId: row.user_id,
    userName: row.user_name,
    body: row.body,
    createdAt: row.created_at instanceof Date
      ? row.created_at.toISOString()
      : new Date(row.created_at).toISOString(),
  };
}

async function findMatch(identifier: string): Promise<MatchRow> {
  const result = await pool.query<MatchRow>(
    `SELECT id, slug
     FROM matches
     WHERE id::text = $1 OR slug = $1
     ORDER BY (id::text = $1) DESC
     LIMIT 1`,
    [identifier],
  );
  const match = result.rows[0];
  if (!match) {
    throw new HttpError(404, "Match not found.");
  }
  return match;
}

function isModerator(role: string): boolean {
  return role === "admin" || role === "moderator";
}

export function createChatRouter(
  rateLimiter: RateLimiter = new ChatRateLimiter(),
  moderateMessage: ChatModerator = moderateChatMessage,
): Router {
  const router = Router();

  router.get("/matches/:matchId/chat", async (request, response) => {
    const identifier = getPathParam(request.params.matchId, "matchId");
    const limit = getLimit(request.query.limit);
    const before = getBefore(request.query.before);
    const match = await findMatch(identifier);
    const cursorCondition = before?.kind === "timestamp"
      ? "AND message.created_at < $2::timestamptz"
      : before?.kind === "id"
        ? `AND (message.created_at, message.id) <
              (SELECT cursor.created_at, cursor.id
               FROM chat_messages cursor
               WHERE cursor.match_id = $1 AND cursor.id = $2::uuid)`
        : "";
    const parameters = before
      ? [match.id, before.value, limit]
      : [match.id, limit];
    const limitParameter = before ? "$3" : "$2";
    const result = await pool.query<ChatRow>(
      `SELECT message.id, message.match_id, message.user_id, users.name AS user_name,
              message.body, message.created_at
       FROM chat_messages message
       JOIN users ON users.id = message.user_id
       WHERE message.match_id = $1 AND message.is_deleted = FALSE
       ${cursorCondition}
       ORDER BY message.created_at DESC, message.id DESC
       LIMIT ${limitParameter}`,
      parameters,
    );
    response.status(200).json({
      messages: result.rows
        .reverse()
        .map((row) => publicMessage(row, match.slug)),
    });
  });

  router.post("/matches/:matchId/chat", authenticate, async (request, response) => {
    const identifier = getPathParam(request.params.matchId, "matchId");
    const body = getChatText(getRequestBody(request.body));
    const match = await findMatch(identifier);
    const userResult = await pool.query<UserModerationRow>(
      "SELECT id, name, muted_until FROM users WHERE id = $1",
      [request.authUser!.id],
    );
    const user = userResult.rows[0];
    if (!user) {
      throw new HttpError(401, "Authenticated user no longer exists.");
    }
    if (user.muted_until) {
      const mutedUntil = user.muted_until instanceof Date
        ? user.muted_until
        : new Date(user.muted_until);
      const remainingSeconds = Math.ceil((mutedUntil.getTime() - Date.now()) / 1_000);
      if (remainingSeconds > 0) {
        response.status(403).json({
          error: "You are muted.",
          remainingSeconds,
          mutedUntil: mutedUntil.toISOString(),
        });
        return;
      }
    }

    // 1. Enforce rate limit before any moderation work.
    const rateLimit = await rateLimiter.consume(user.id, match.id);
    if (!rateLimit.allowed) {
      response.set("Retry-After", String(Math.max(1, Math.ceil(rateLimit.retryAfterMs / 1_000))));
      response.status(429).json({ error: "Too many messages. Please slow down." });
      return;
    }

    // 2. Run deterministic local checks before calling Gemini moderation.
    const localModerationReason = getModerationReason(body);
    if (localModerationReason) {
      throw new HttpError(422, localModerationReason);
    }

    // 3. Call Gemini moderation (with automatic local fallback on unset key/error/timeout).
    const moderation = await moderateMessage(body);
    if (moderation.reason) {
      throw new HttpError(422, moderation.reason);
    }

    const result = await pool.query<Omit<ChatRow, "user_name">>(
      `INSERT INTO chat_messages (match_id, user_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, match_id, user_id, body, created_at`,
      [match.id, user.id, body],
    );
    const inserted = result.rows[0];
    if (!inserted) {
      throw new Error("Chat message insertion did not return the created message.");
    }
    const message = publicMessage({ ...inserted, user_name: user.name }, match.slug);
    publishChatMessage(match.id, message);
    response.status(201).json({ message });
  });

  router.delete(
    "/matches/:matchId/chat/:messageId",
    authenticate,
    async (request, response) => {
      const match = await findMatch(getPathParam(request.params.matchId, "matchId"));
      const messageId = getPathParam(request.params.messageId, "messageId");
      const existing = await pool.query<{ id: string; user_id: string }>(
        `SELECT id, user_id
         FROM chat_messages
         WHERE id = $1 AND match_id = $2 AND is_deleted = FALSE`,
        [messageId, match.id],
      );
      const message = existing.rows[0];
      if (!message) {
        throw new HttpError(404, "Chat message not found.");
      }
      const user = request.authUser!;
      if (message.user_id !== user.id && !isModerator(user.role)) {
        throw new HttpError(403, "Forbidden.");
      }

      const deleted = await pool.query(
        `UPDATE chat_messages
         SET is_deleted = TRUE, deleted_by = $3, deleted_at = now()
         WHERE id = $1 AND match_id = $2 AND is_deleted = FALSE
         RETURNING id`,
        [messageId, match.id, user.id],
      );
      if (deleted.rowCount !== 1) {
        throw new HttpError(404, "Chat message not found.");
      }
      publishChatDeleted(match.id, match.slug, messageId);
      response.status(200).json({ matchId: match.slug, messageId });
    },
  );

  router.post(
    "/admin/users/:userId/mute",
    authenticate,
    requireAnyRole("admin", "moderator"),
    async (request, response) => {
      const userId = getPathParam(request.params.userId, "userId");
      const body = getRequestBody(request.body);
      const durationMinutes = body.durationMinutes;
      if (
        typeof durationMinutes !== "number" ||
        !Number.isInteger(durationMinutes) ||
        durationMinutes < 0 ||
        durationMinutes > 1_440
      ) {
        throw new HttpError(400, "durationMinutes must be an integer between 0 and 1440.");
      }
      const result = await pool.query<{ id: string; muted_until: Date | null }>(
        `UPDATE users
         SET muted_until = CASE
           WHEN $2 = 0 THEN NULL
           ELSE now() + ($2 * interval '1 minute')
         END
         WHERE id = $1
         RETURNING id, muted_until`,
        [userId, durationMinutes],
      );
      const user = result.rows[0];
      if (!user) {
        throw new HttpError(404, "User not found.");
      }
      response.status(200).json({
        userId: user.id,
        mutedUntil: user.muted_until?.toISOString() ?? null,
      });
    },
  );

  return router;
}


