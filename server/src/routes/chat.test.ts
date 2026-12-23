import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { issueAccessToken, type AuthenticatedUser } from "../auth/tokens.js";
import { ChatRateLimiter } from "../chat/rateLimiter.js";

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
}));

vi.mock("../db/pool.js", () => ({
  pool: { query: queryMock, connect: vi.fn() },
}));

import { createApp } from "../app.js";
import { subscribeToChatEvents } from "../realtime/chatPublisher.js";

const previousJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const fan: AuthenticatedUser = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "chat-fan@example.test",
  role: "fan",
};
const otherFan: AuthenticatedUser = {
  id: "00000000-0000-4000-8000-000000000002",
  email: "chat-other@example.test",
  role: "fan",
};
const admin: AuthenticatedUser = {
  id: "00000000-0000-4000-8000-000000000003",
  email: "chat-admin@example.test",
  role: "admin",
};
const moderator: AuthenticatedUser = {
  id: "00000000-0000-4000-8000-000000000004",
  email: "chat-moderator@example.test",
  role: "moderator",
};
const match = { id: "00000000-0000-4000-8000-000000000010", slug: "demo" };
const messageId = "00000000-0000-4000-8000-000000000020";
const rateLimiter = new ChatRateLimiter();
const tokens = new Map(
  [fan, otherFan, admin, moderator].map((user) => [user.id, issueAccessToken(user)]),
);

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createApp({ chatRateLimiter: rateLimiter }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  queryMock.mockReset();
  rateLimiter.reset();
  delete process.env.CHAT_BANNED_WORDS;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (previousJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = previousJwtSecret;
  }
});

function authorization(user: AuthenticatedUser): string {
  return `Bearer ${tokens.get(user.id)}`;
}

function mockMatch(): void {
  queryMock.mockResolvedValueOnce({ rows: [match] });
}

function postMessage(body: unknown, user: AuthenticatedUser = fan): Promise<Response> {
  return fetch(`${baseUrl}/api/matches/demo/chat`, {
    method: "POST",
    headers: {
      Authorization: authorization(user),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ body }),
  });
}

describe("chat API", () => {
  it("returns an empty chat history and validates pagination inputs", async () => {
    mockMatch();
    queryMock.mockResolvedValueOnce({ rows: [] });

    const empty = await fetch(`${baseUrl}/api/matches/demo/chat`);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ messages: [] });
    expect(queryMock.mock.calls[1][1]).toEqual([match.id, 50]);

    const invalidLimit = await fetch(`${baseUrl}/api/matches/demo/chat?limit=101`);
    expect(invalidLimit.status).toBe(400);
    const invalidBefore = await fetch(`${baseUrl}/api/matches/demo/chat?before=not-a-cursor`);
    expect(invalidBefore.status).toBe(400);
  });

  it("returns history chronologically and applies cursor pagination", async () => {
    const older = new Date("2026-10-01T10:00:00.000Z");
    const newer = new Date("2026-10-01T10:01:00.000Z");
    mockMatch();
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          id: messageId,
          match_id: match.id,
          user_id: fan.id,
          user_name: "A Fan",
          body: "Four!",
          created_at: newer,
        },
        {
          id: "00000000-0000-4000-8000-000000000021",
          match_id: match.id,
          user_id: otherFan.id,
          user_name: "Another Fan",
          body: "Great shot",
          created_at: older,
        },
      ],
    });

    const response = await fetch(
      `${baseUrl}/api/matches/demo/chat?limit=2&before=2026-10-01T10%3A02%3A00.000Z`,
    );
    const body = await response.json() as {
      messages: Array<{ id: string; matchId: string; userName: string }>;
    };
    expect(response.status).toBe(200);
    expect(body.messages.map((entry) => entry.id)).toEqual([
      "00000000-0000-4000-8000-000000000021",
      messageId,
    ]);
    expect(body.messages[0]).toMatchObject({ matchId: "demo", userName: "Another Fan" });
    expect(queryMock.mock.calls[1][0]).toMatch(/created_at < \$2::timestamptz/);
    expect(queryMock.mock.calls[1][1]).toEqual([match.id, "2026-10-01T10:02:00.000Z", 2]);
  });

  it("requires authentication and rejects empty or oversized posts", async () => {
    const unauthenticated = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Hello" }),
    });
    expect(unauthenticated.status).toBe(401);

    expect((await postMessage("  ")).status).toBe(400);
    expect((await postMessage("x".repeat(301))).status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("persists a valid post and publishes chat:message", async () => {
    mockMatch();
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: fan.id, name: "A Fan", muted_until: null }] })
      .mockResolvedValueOnce({
        rows: [{
          id: messageId,
          match_id: match.id,
          user_id: fan.id,
          body: "Four!",
          created_at: new Date("2026-10-01T10:00:00.000Z"),
        }],
      });
    const listener = vi.fn();
    const unsubscribe = subscribeToChatEvents(listener);

    try {
      const response = await postMessage("  Four!  ");
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({
        message: {
          id: messageId,
          matchId: "demo",
          userId: fan.id,
          userName: "A Fan",
          body: "Four!",
          createdAt: "2026-10-01T10:00:00.000Z",
        },
      });
      expect(queryMock.mock.calls[2][0]).toMatch(/INSERT INTO chat_messages/);
      expect(queryMock.mock.calls[2][1]).toEqual([match.id, fan.id, "Four!"]);
      expect(listener).toHaveBeenCalledWith(match.id, "demo", {
        type: "chat:message",
        message: expect.objectContaining({ id: messageId, body: "Four!" }),
      });
    } finally {
      unsubscribe();
    }
  });

  it("blocks moderated content before inserting the message", async () => {
    mockMatch();
    queryMock.mockResolvedValueOnce({ rows: [{ id: fan.id, name: "A Fan", muted_until: null }] });
    const response = await postMessage("That was shit.");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Message contains language that is not allowed.",
    });
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it("returns 429 with Retry-After after five messages in ten seconds", async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM matches")) {
        return { rows: [match] };
      }
      if (sql.includes("FROM users")) {
        return { rows: [{ id: fan.id, name: "A Fan", muted_until: null }] };
      }
      return {
        rows: [{
          id: messageId,
          match_id: match.id,
          user_id: fan.id,
          body: "Go Tigers",
          created_at: new Date("2026-10-01T10:00:00.000Z"),
        }],
      };
    });

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => postMessage("Go Tigers")),
    );
    expect(responses.slice(0, 5).map((response) => response.status)).toEqual([
      201, 201, 201, 201, 201,
    ]);
    expect(responses[5]?.status).toBe(429);
    expect(responses[5]?.headers.get("retry-after")).toBeTruthy();
    expect(await responses[5]?.json()).toEqual({
      error: "Too many messages. Please slow down.",
    });
  });

  it("soft-deletes as the owner or moderator and broadcasts chat:deleted", async () => {
    for (const user of [fan, admin, moderator]) {
      mockMatch();
      queryMock
        .mockResolvedValueOnce({ rows: [{ id: messageId, user_id: fan.id }] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: messageId }] });
      const listener = vi.fn();
      const unsubscribe = subscribeToChatEvents(listener);
      try {
        const response = await fetch(
          `${baseUrl}/api/matches/demo/chat/${messageId}`,
          { method: "DELETE", headers: { Authorization: authorization(user) } },
        );
        expect(response.status).toBe(200);
        expect(queryMock.mock.calls[2][0]).toMatch(/deleted_by = \$3, deleted_at = now\(\)/);
        expect(queryMock.mock.calls[2][1]).toEqual([messageId, match.id, user.id]);
        expect(listener).toHaveBeenCalledWith(match.id, "demo", {
          type: "chat:deleted",
          matchId: "demo",
          messageId,
        });
      } finally {
        unsubscribe();
      }
      queryMock.mockReset();
    }
  });

  it("forbids another fan from deleting a message and returns 404 for missing messages", async () => {
    mockMatch();
    queryMock.mockResolvedValueOnce({ rows: [{ id: messageId, user_id: fan.id }] });
    const forbidden = await fetch(`${baseUrl}/api/matches/demo/chat/${messageId}`, {
      method: "DELETE",
      headers: { Authorization: authorization(otherFan) },
    });
    expect(forbidden.status).toBe(403);
    expect(queryMock).toHaveBeenCalledTimes(2);

    queryMock.mockReset();
    mockMatch();
    queryMock.mockResolvedValueOnce({ rows: [] });
    const missing = await fetch(`${baseUrl}/api/matches/demo/chat/${messageId}`, {
      method: "DELETE",
      headers: { Authorization: authorization(fan) },
    });
    expect(missing.status).toBe(404);
  });

  it("allows an admin to mute and unmute a user and blocks muted posts", async () => {
    const mutedUntil = new Date(Date.now() + 60_000);
    queryMock.mockResolvedValueOnce({ rows: [{ id: fan.id, muted_until: mutedUntil }] });
    const muted = await fetch(`${baseUrl}/api/admin/users/${fan.id}/mute`, {
      method: "POST",
      headers: {
        Authorization: authorization(admin),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ durationMinutes: 10 }),
    });
    expect(muted.status).toBe(200);
    expect(queryMock.mock.calls[0][1]).toEqual([fan.id, 10]);

    mockMatch();
    queryMock.mockResolvedValueOnce({ rows: [{ id: fan.id, name: "A Fan", muted_until: mutedUntil }] });
    const blocked = await postMessage("Hello");
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).remainingSeconds).toBeGreaterThan(0);
    expect(queryMock).toHaveBeenCalledTimes(3);

    const unauthorized = await fetch(`${baseUrl}/api/admin/users/${fan.id}/mute`, {
      method: "POST",
      headers: {
        Authorization: authorization(otherFan),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ durationMinutes: 0 }),
    });
    expect(unauthorized.status).toBe(403);
    expect(queryMock).toHaveBeenCalledTimes(3);

    queryMock.mockResolvedValueOnce({ rows: [{ id: fan.id, muted_until: null }] });
    const unmuted = await fetch(`${baseUrl}/api/admin/users/${fan.id}/mute`, {
      method: "POST",
      headers: {
        Authorization: authorization(moderator),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ durationMinutes: 0 }),
    });
    expect(unmuted.status).toBe(200);
    expect(queryMock.mock.calls[3][1]).toEqual([fan.id, 0]);
    expect(await unmuted.json()).toEqual({ userId: fan.id, mutedUntil: null });
  });
});
