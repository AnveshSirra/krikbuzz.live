import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("../db/pool.js", () => ({ pool: { query: queryMock } }));

import { createApp } from "../app.js";

const previousJwtSecret = process.env.JWT_SECRET;
const previousGeminiKey = process.env.GEMINI_API_KEY;
process.env.JWT_SECRET = randomBytes(32).toString("hex");
delete process.env.GEMINI_API_KEY;

const matchRow = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "demo",
  title: "Tigers vs Falcons",
  team_a: "Tigers",
  team_b: "Falcons",
  venue: "National Stadium",
  status: "live",
  current_innings: 2,
  overs_limit: 20,
};

function deliveryRow(
  seq: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    id: `ball-${seq}`,
    seq,
    match_id: matchRow.id,
    innings: 2,
    over_number: 1,
    ball_in_over: seq,
    runs_off_bat: 4,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: "Rohan Nair",
    non_striker: "Vikram Das",
    bowler: "Samir Khan",
    commentary: `Ball ${seq}`,
    ...overrides,
  };
}

const deliveries = [
  deliveryRow(1, { innings: 1, runs_off_bat: 4, striker: "Arjun Rao", bowler: "Dev Malhotra" }),
  deliveryRow(2, {
    innings: 1,
    runs_off_bat: 0,
    wicket_type: "bowled",
    dismissed_player: "Arjun Rao",
    striker: "Arjun Rao",
    bowler: "Dev Malhotra",
    commentary: "Bowled!",
  }),
  deliveryRow(3, { runs_off_bat: 6, ball_in_over: 1 }),
  deliveryRow(4, { runs_off_bat: 0, ball_in_over: 2, commentary: "Dot ball." }),
];

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  queryMock.mockReset();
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
  if (previousGeminiKey === undefined) {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = previousGeminiKey;
  }
});

describe("GET /api/matches/:id/innings-summary", () => {
  it("returns a grounded deterministic summary for the current innings", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [matchRow] })
      .mockResolvedValueOnce({ rows: deliveries });

    const response = await fetch(`${baseUrl}/api/matches/demo/innings-summary`);
    const body = (await response.json()) as {
      matchId: string;
      innings: number;
      inningsOptions: number[];
      hasDeliveries: boolean;
      summary: string;
      source: string;
      scorecard: { runs: number; wickets: number; overs: string };
      aggregates: { fours: number; sixes: number; wicketsList: unknown[] };
    };

    expect(response.status).toBe(200);
    expect(body.matchId).toBe("demo");
    expect(body.innings).toBe(2);
    expect(body.inningsOptions).toEqual([1, 2]);
    expect(body.hasDeliveries).toBe(true);
    expect(body.source).toBe("fallback");
    expect(body.summary).toContain("Tigers vs Falcons, innings 2: 6/0 in 0.2 overs");
    expect(body.scorecard).toEqual({
      runs: 6,
      wickets: 0,
      legalBalls: 2,
      overs: "0.2",
      runRate: 18,
    });
    expect(body.aggregates.sixes).toBe(1);
    expect(body.aggregates.wicketsList).toEqual([]);
    expect(queryMock.mock.calls[0][1]).toEqual(["demo"]);
    expect(queryMock.mock.calls[1][1]).toEqual([matchRow.id]);
    expect(queryMock.mock.calls[1][0]).toMatch(/ORDER BY seq ASC/i);
  });

  it("supports an explicit earlier innings parameter", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [matchRow] })
      .mockResolvedValueOnce({ rows: deliveries });

    const response = await fetch(`${baseUrl}/api/matches/demo/innings-summary?innings=1`);
    const body = (await response.json()) as { innings: number; summary: string };

    expect(response.status).toBe(200);
    expect(body.innings).toBe(1);
    expect(body.summary).toContain("innings 1: 4/1 in 0.2 overs");
    expect(body.summary).toContain("Arjun Rao (bowled, Dev Malhotra) at 1.2");
  });

  it("validates innings as a positive integer", async () => {
    for (const value of ["0", "-1", "abc", "1.5"]) {
      const response = await fetch(`${baseUrl}/api/matches/demo/innings-summary?innings=${value}`);
      expect(response.status).toBe(400);
    }
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing match or unavailable innings", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });
    const missingMatch = await fetch(`${baseUrl}/api/matches/unknown/innings-summary`);
    expect(missingMatch.status).toBe(404);

    queryMock
      .mockResolvedValueOnce({ rows: [matchRow] })
      .mockResolvedValueOnce({ rows: deliveries });
    const missingInnings = await fetch(`${baseUrl}/api/matches/demo/innings-summary?innings=3`);
    expect(missingInnings.status).toBe(404);
  });
});
