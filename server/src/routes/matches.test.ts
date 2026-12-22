import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { issueAccessToken } from "../auth/tokens.js";
import type { SimulationResult } from "../simulator/simulateBall.js";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));

vi.mock("../db/pool.js", () => ({
  pool: { query: queryMock },
}));

import { createApp } from "../app.js";

const previousJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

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
    over_number: 2,
    ball_in_over: 1,
    runs_off_bat: 4,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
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
const fanToken = issueAccessToken(fan);
const adminToken = issueAccessToken(admin);

beforeAll(async () => {
  server = createApp({ simulateBall }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(() => {
  queryMock.mockReset();
  simulateBall.mockClear();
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

describe("match routes", () => {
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
      .mockResolvedValueOnce({ rows: [{ id: "match-id" }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 12, match_id: "match-id" },
          { seq: 11, match_id: "match-id" },
        ],
      });

    const response = await fetch(`${baseUrl}/api/matches/demo/balls?since=10`, {
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    const body = (await response.json()) as { balls: Array<{ seq: number }> };

    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["balls"]);
    expect(body.balls.map((ball) => ball.seq)).toEqual([11, 12]);
    expect(queryMock.mock.calls[1][0]).toMatch(/seq > \$2[\s\S]*ORDER BY seq ASC/i);
    expect(queryMock.mock.calls[1][1]).toEqual(["match-id", 10]);
  });

  it("uses zero as the default since value", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: "match-id" }] })
      .mockResolvedValueOnce({ rows: [{ seq: 1, match_id: "match-id" }] });

    const response = await fetch(`${baseUrl}/api/matches/demo/balls`, {
      headers: { Authorization: `Bearer ${fanToken}` },
    });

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

    const response = await fetch(`${baseUrl}/api/matches`, {
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    const body = (await response.json()) as {
      matches: Array<{ slug: string; scorecard: SimulationResult["scorecard"] }>;
    };

    expect(response.status).toBe(200);
    expect(body.matches[0].scorecard).toEqual({
      runs: 5,
      wickets: 0,
      legalBalls: 1,
      overs: "0.1",
      runRate: 30,
    });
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
});
