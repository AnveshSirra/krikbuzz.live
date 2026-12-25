import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { issueAccessToken } from "../auth/tokens.js";
import type { SimulationResult } from "../simulator/simulateBall.js";

const { queryMock, connectMock, clientQueryMock, releaseMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  connectMock: vi.fn(),
  clientQueryMock: vi.fn(),
  releaseMock: vi.fn(),
}));

vi.mock("../db/pool.js", () => ({
  pool: { query: queryMock, connect: connectMock },
}));

import { createApp } from "../app.js";
import { ChatRateLimiter } from "../chat/rateLimiter.js";
import { HttpError } from "../http/errors.js";
import { subscribeToCommittedBalls } from "../realtime/ballPublisher.js";

const previousJwtSecret = process.env.JWT_SECRET;
const previousEnableAiCommentary = process.env.ENABLE_AI_COMMENTARY;
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.ENABLE_AI_COMMENTARY = "false";

const fan = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "route-fan@example.test",
  role: "fan" as const,
};
const admin = {
  id: "00000000-0000-4000-8000-000000000002",
  email: "route-admin@example.test",
  role: "admin" as const,
};
const simulationResult: SimulationResult = {
  ball: {
    id: "00000000-0000-4000-8000-000000000003",
    seq: 25,
    match_id: "00000000-0000-4000-8000-000000000004",
    innings: 2,
    over_number: 2,
    ball_in_over: 1,
    runs_off_bat: 4,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: null,
    non_striker: null,
    bowler: null,
    commentary: "Played for 4.",
    created_at: new Date("2026-01-01T00:00:00.000Z"),
  },
  scorecard: {
    runs: 18,
    wickets: 1,
    legalBalls: 7,
    overs: "1.1",
    runRate: 15.43,
  },
};

let server: Server;
let baseUrl: string;
const simulateBall = vi.fn(async (_identifier: string) => simulationResult);
const askMatch = vi.fn(async (_identifier: string, _question: string) => ({
  answer: "Tigers are 18/1 in 1.1 overs.",
  source: "fallback" as const,
}));
const askRateLimiter = new ChatRateLimiter({ maximumMessages: 10, windowMs: 60_000 });
const fanToken = issueAccessToken(fan);
const adminToken = issueAccessToken(admin);

beforeAll(async () => {
  server = createApp({ simulateBall, askMatch, askRateLimiter }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(() => {
  queryMock.mockReset();
  connectMock.mockReset();
  clientQueryMock.mockReset();
  releaseMock.mockReset();
  simulateBall.mockClear();
  askMatch.mockClear();
  askRateLimiter.reset();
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

  if (previousEnableAiCommentary === undefined) {
    delete process.env.ENABLE_AI_COMMENTARY;
  } else {
    process.env.ENABLE_AI_COMMENTARY = previousEnableAiCommentary;
  }
});

describe("match routes", () => {
  it("registers M4 routes at startup and keeps them stable after repeated ball reads", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id" }] })
      .mockResolvedValueOnce({ rows: [] });
    const leaderboardBeforeBalls = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    expect(leaderboardBeforeBalls.status).toBe(200);
    expect(await leaderboardBeforeBalls.json()).toEqual({ leaderboard: [] });

    const predictionBeforeBalls = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });
    expect(predictionBeforeBalls.status).toBe(401);

    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "match-id" }] })
      .mockResolvedValueOnce({ rows: [] });
    expect((await fetch(`${baseUrl}/api/matches/demo/balls?since=0`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/matches/demo/balls?since=0`)).status).toBe(200);
    const leaderboardAfterBalls = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    expect(leaderboardAfterBalls.status).toBe(200);
  });

  it("requires a bearer token for simulation and forbids fans", async () => {
    const missing = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: "POST" });
    expect(missing.status).toBe(401);

    const forbidden = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    expect(forbidden.status).toBe(403);
    expect(simulateBall).not.toHaveBeenCalled();
  });

  it("allows an admin to simulate one ball", async () => {
    const response = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as SimulationResult;
    expect(body.ball.seq).toBe(simulationResult.ball.seq);
    expect(body.scorecard).toEqual(simulationResult.scorecard);
    expect(simulateBall).toHaveBeenCalledWith("demo");
  });

  it("returns only balls with seq greater than since, ordered by seq", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 12, match_id: "match-id", striker: "Arjun Rao", non_striker: "Kabir Sen", bowler: "Dev Malhotra" },
          { seq: 11, match_id: "match-id", striker: "Kabir Sen", non_striker: "Arjun Rao", bowler: "Dev Malhotra" },
        ],
      });

    const response = await fetch(`${baseUrl}/api/matches/demo/balls?since=10`);
    const body = (await response.json()) as {
      balls: Array<{
        seq: number;
        match_id: string;
        striker: string;
        non_striker: string;
        bowler: string;
      }>;
    };

    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["balls"]);
    expect(body.balls.map((ball) => ball.seq)).toEqual([11, 12]);
    expect(body.balls[0]).toMatchObject({
      match_id: "demo",
      striker: "Kabir Sen",
      non_striker: "Arjun Rao",
      bowler: "Dev Malhotra",
    });
    expect(queryMock.mock.calls[1][0]).toMatch(/seq > \$2[\s\S]*ORDER BY seq ASC/i);
    expect(queryMock.mock.calls[1][1]).toEqual(["match-id", 10]);
  });

  it("uses zero as the default since value", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] })
      .mockResolvedValueOnce({ rows: [{ seq: 1, match_id: "match-id" }] });

    const response = await fetch(`${baseUrl}/api/matches/demo/balls`);

    expect(response.status).toBe(200);
    expect(queryMock.mock.calls[1][1]).toEqual(["match-id", 0]);
  });

  it("computes scorecard fields from legal and illegal deliveries on match reads", async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [
          {
            id: "match-id",
            slug: "demo",
            title: "Demo",
            team_a: "Tigers",
            team_b: "Falcons",
            venue: "Arena",
            status: "live",
            current_innings: 1,
            overs_limit: 20,
            score: {},
            created_at: new Date("2026-01-01T00:00:00.000Z"),
            updated_at: new Date("2026-01-01T00:00:00.000Z"),
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "ball-2",
            seq: 2,
            match_id: "match-id",
            innings: 1,
            over_number: 1,
            ball_in_over: 2,
            runs_off_bat: 0,
            extras: 1,
            is_legal: false,
            wicket_type: null,
            dismissed_player: null,
            commentary: "Wide.",
            created_at: new Date("2026-01-01T00:00:02.000Z"),
          },
          {
            id: "ball-1",
            seq: 1,
            match_id: "match-id",
            innings: 1,
            over_number: 1,
            ball_in_over: 1,
            runs_off_bat: 4,
            extras: 0,
            is_legal: true,
            wicket_type: null,
            dismissed_player: null,
            commentary: "Four.",
            created_at: new Date("2026-01-01T00:00:01.000Z"),
          },
        ],
      });

    const response = await fetch(`${baseUrl}/api/matches`);
    const body = (await response.json()) as {
      matches: Array<{ id: string; slug: string; scorecard: SimulationResult["scorecard"] }>;
    };

    expect(response.status).toBe(200);
    expect(body.matches[0].id).toBe("demo");
    expect(body.matches[0].scorecard).toEqual({
      runs: 5,
      wickets: 0,
      legalBalls: 1,
      overs: "0.1",
      runRate: 30,
    });
  });

  it("resolves the demo identifier for match detail reads", async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: "match-id",
          slug: "demo",
          title: "Demo",
          team_a: "Tigers",
          team_b: "Falcons",
          venue: "Arena",
          status: "live",
          current_innings: 1,
          overs_limit: 20,
          score: {},
          created_at: new Date("2026-01-01T00:00:00.000Z"),
          updated_at: new Date("2026-01-01T00:00:00.000Z"),
        }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const response = await fetch(`${baseUrl}/api/matches/demo`);
    const body = (await response.json()) as { match: { id: string } };

    expect(response.status).toBe(200);
    expect(body.match.id).toBe("demo");
    expect(queryMock.mock.calls[0][0]).toMatch(/slug = \$1 OR id::text = \$1/);
  });

  it("returns demo ids and player names from delivery history", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] })
      .mockResolvedValueOnce({
        rows: [{
          id: "ball-id",
          seq: 1,
          match_id: "match-id",
          innings: 1,
          over_number: 1,
          ball_in_over: 1,
          runs_off_bat: 1,
          extras: 0,
          is_legal: true,
          wicket_type: null,
          dismissed_player: null,
          striker: "Arjun Rao",
          non_striker: "Kabir Sen",
          bowler: "Dev Malhotra",
          commentary: "Worked for one.",
          created_at: new Date("2026-01-01T00:00:00.000Z"),
        }],
      });

    const response = await fetch(`${baseUrl}/api/matches/demo/deliveries`);
    const body = (await response.json()) as {
      deliveries: Array<{ match_id: string; striker: string; non_striker: string; bowler: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.deliveries[0]).toMatchObject({
      match_id: "demo",
      striker: "Arjun Rao",
      non_striker: "Kabir Sen",
      bowler: "Dev Malhotra",
    });
  });

  it("accepts optional player names on admin delivery creation", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id" }] });
    connectMock.mockResolvedValue({
      query: clientQueryMock,
      release: releaseMock,
    });
    clientQueryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: "match-id", slug: "demo", current_innings: 1, score: {} }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: "ball-id",
          seq: 2,
          match_id: "match-id",
          innings: 1,
          over_number: 1,
          ball_in_over: 2,
          runs_off_bat: 4,
          extras: 0,
          is_legal: true,
          wicket_type: null,
          dismissed_player: null,
          striker: "Arjun Rao",
          non_striker: "Kabir Sen",
          bowler: "Dev Malhotra",
          commentary: null,
          created_at: new Date("2026-01-01T00:00:00.000Z"),
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          runs_off_bat: 4,
          extras: 0,
          is_legal: true,
          wicket_type: null,
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const published = vi.fn(() => {
      expect(clientQueryMock.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    });
    const unsubscribe = subscribeToCommittedBalls(published);

    const response = await fetch(`${baseUrl}/api/admin/matches/demo/deliveries`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        overNumber: 1,
        ballInOver: 2,
        runsOffBat: 4,
        striker: "Arjun Rao",
        nonStriker: "Kabir Sen",
        bowler: "Dev Malhotra",
      }),
    });
    unsubscribe();
    const body = (await response.json()) as {
      delivery: { match_id: string; striker: string; non_striker: string; bowler: string };
    };

    expect(response.status).toBe(201);
    expect(body.delivery).toMatchObject({
      match_id: "demo",
      striker: "Arjun Rao",
      non_striker: "Kabir Sen",
      bowler: "Dev Malhotra",
    });
    expect(clientQueryMock.mock.calls[2][1].slice(9, 12)).toEqual([
      "Arjun Rao",
      "Kabir Sen",
      "Dev Malhotra",
    ]);
    expect(clientQueryMock.mock.calls[1][0]).toMatch(/FOR UPDATE/i);
    expect(clientQueryMock.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    expect(releaseMock).toHaveBeenCalledOnce();
    expect(published).toHaveBeenCalledOnce();
  });

  it("keeps the existing admin match creation route", async () => {
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          id: "new-match-id",
          slug: "new-match",
          title: "New Match",
          team_a: "Tigers",
          team_b: "Falcons",
          venue: "Arena",
          status: "scheduled",
          current_innings: 1,
          overs_limit: 20,
          score: {},
          created_at: new Date("2026-01-01T00:00:00.000Z"),
          updated_at: new Date("2026-01-01T00:00:00.000Z"),
        },
      ],
    });

    const response = await fetch(`${baseUrl}/api/admin/matches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        slug: "new-match",
        title: "New Match",
        teamA: "Tigers",
        teamB: "Falcons",
        venue: "Arena",
      }),
    });

    expect(response.status).toBe(201);
    expect(queryMock).toHaveBeenCalledOnce();
  });

  it("requires a bearer token for predictions", async () => {
    const response = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });

    expect(response.status).toBe(401);
  });

  it("submits one prediction for the next unstarted over", async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] });
    connectMock.mockResolvedValue({
      query: clientQueryMock,
      release: releaseMock,
    });
    clientQueryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: "match-id", slug: "demo", status: "live", current_innings: 1, overs_limit: 20 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const response = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fanToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      prediction: { innings: 1, over: 1, bucket: "6-10" },
    });
    expect(clientQueryMock.mock.calls[3][0]).toMatch(/INSERT INTO predictions/i);
  });

  it("rejects bad buckets and wrong or locked overs", async () => {
    const bad = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fanToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "bad" }),
    });
    expect(bad.status).toBe(400);

    queryMock.mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] });
    connectMock.mockResolvedValue({
      query: clientQueryMock,
      release: releaseMock,
    });
    clientQueryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: "match-id", slug: "demo", status: "live", current_innings: 1, overs_limit: 20 }],
      })
      .mockResolvedValueOnce({
        rows: [{ innings: 1, over_number: 1, ball_in_over: 1, is_legal: false }],
      });

    const locked = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fanToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });
    expect(locked.status).toBe(409);
  });

  it("returns a public leaderboard without emails or hashes", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id" }] })
      .mockResolvedValueOnce({
        rows: [{
          user_id: "fan-id",
          name: "Fan One",
          points: 13,
          predictions: 2,
        }],
      });

    const response = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      leaderboard: [{
        rank: 1,
        userId: "fan-id",
        name: "Fan One",
        points: 13,
        predictions: 2,
      }],
    });
  });

  it("returns the leaderboard for a match UUID", async () => {
    const matchId = "00000000-0000-4000-8000-000000000010";
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: matchId }] })
      .mockResolvedValueOnce({
        rows: [{
          user_id: "fan-id",
          name: "Fan One",
          points: 10,
          predictions: 1,
        }],
      });

    const response = await fetch(`${baseUrl}/api/matches/${matchId}/leaderboard`);

    expect(response.status).toBe(200);
    expect(queryMock.mock.calls[0][1]).toEqual([matchId]);
    expect(await response.json()).toEqual({
      leaderboard: [{
        rank: 1,
        userId: "fan-id",
        name: "Fan One",
        points: 10,
        predictions: 1,
      }],
    });
  });

  it("returns 404 for an unknown leaderboard match", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    const response = await fetch(`${baseUrl}/api/matches/unknown/leaderboard`);

    expect(response.status).toBe(404);
  });

  it("returns 409 for a duplicate prediction", async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ id: "match-id", slug: "demo" }] });
    connectMock.mockResolvedValue({
      query: clientQueryMock,
      release: releaseMock,
    });
    clientQueryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: "match-id", slug: "demo", status: "live", current_innings: 1, overs_limit: 20 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "23505" }));

    const response = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fanToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });

    expect(response.status).toBe(409);
  });

  it("validates POST /api/matches/:id/ask payloads with 400", async () => {
    for (const payload of [
      {},
      { question: "" },
      { question: "   " },
      { question: 42 },
      { question: "x".repeat(301) },
    ]) {
      const response = await fetch(`${baseUrl}/api/matches/demo/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(400);
    }
    expect(askMatch).not.toHaveBeenCalled();
  });

  it("returns 404 when POST /api/matches/:id/ask targets a missing match", async () => {
    askMatch.mockRejectedValueOnce(new HttpError(404, "Match not found."));

    const response = await fetch(`${baseUrl}/api/matches/missing-match/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the score?" }),
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Match not found." });
  });

  it("answers POST /api/matches/:id/ask with 200 { answer } and supports optional Bearer auth", async () => {
    const publicResponse = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "  What is the score?  " }),
    });

    expect(publicResponse.status).toBe(200);
    expect(await publicResponse.json()).toEqual({ answer: "Tigers are 18/1 in 1.1 overs." });
    expect(askMatch).toHaveBeenCalledWith("demo", "What is the score?");

    const invalidBearerResponse = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: "POST",
      headers: {
        Authorization: "Bearer invalid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "Overs bowled?" }),
    });
    expect(invalidBearerResponse.status).toBe(200);
  });

  it("rate limits POST /api/matches/:id/ask per IP or authenticated user with 429 and Retry-After", async () => {
    for (let i = 0; i < 10; i += 1) {
      const response = await fetch(`${baseUrl}/api/matches/demo/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "What is the score?" }),
      });
      expect(response.status).toBe(200);
    }

    const limitedIpResponse = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the score?" }),
    });
    expect(limitedIpResponse.status).toBe(429);
    expect(Number(limitedIpResponse.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

    // Authenticated user gets an independent bucket.
    const authedResponse = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${fanToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "What is the score?" }),
    });
    expect(authedResponse.status).toBe(200);
  });
});
