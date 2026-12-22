import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { connectMock, queryMock, releaseMock } = vi.hoisted(() => ({
  connectMock: vi.fn(),
  queryMock: vi.fn(),
  releaseMock: vi.fn(),
}));

vi.mock("../db/pool.js", () => ({
  pool: { connect: connectMock },
}));

import { simulateMatchBall } from "./simulateBall.js";

const demoMatchId = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  connectMock.mockResolvedValue({ query: queryMock, release: releaseMock });
});

afterEach(() => {
  vi.resetAllMocks();
});

describe("simulateMatchBall", () => {
  it("starts the next demo innings when the prior one is completed", async () => {
    const newBall = {
      id: "00000000-0000-4000-8000-000000000002",
      seq: 100,
      match_id: demoMatchId,
      innings: 2,
      over_number: 1,
      ball_in_over: 1,
      runs_off_bat: 1,
      extras: 0,
      is_legal: true,
      wicket_type: null,
      dismissed_player: null,
      commentary: "Played for 1.",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
    };

    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{
          id: demoMatchId,
          slug: "demo",
          status: "completed",
          current_innings: 1,
          overs_limit: 20,
          score: { runs: 99 },
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [newBall] })
      .mockResolvedValueOnce({
        rows: [{ runs_off_bat: 1, extras: 0, is_legal: true, wicket_type: null }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await simulateMatchBall("demo");

    expect(result.ball).toEqual(newBall);
    expect(result.scorecard).toEqual({
      runs: 1,
      wickets: 0,
      legalBalls: 1,
      overs: "0.1",
      runRate: 6,
    });
    expect(queryMock.mock.calls[2][1]).toEqual([demoMatchId, 2]);
    expect(queryMock.mock.calls[4][0]).toMatch(/match_id, innings, over_number/i);
    expect(queryMock.mock.calls[4][1][1]).toBe(2);
    expect(queryMock.mock.calls.some(([sql]) => /DELETE FROM deliveries/i.test(sql))).toBe(false);
    expect(queryMock.mock.calls[6][1][1]).toBe(2);
    expect(queryMock.mock.calls[6][1][2]).toBe("live");
    expect(releaseMock).toHaveBeenCalledOnce();
  });

  it("marks an innings completed when it reaches the configured over limit", async () => {
    const newBall = {
      id: "00000000-0000-4000-8000-000000000003",
      seq: 101,
      match_id: demoMatchId,
      innings: 3,
      over_number: 1,
      ball_in_over: 1,
      runs_off_bat: 0,
      extras: 0,
      is_legal: true,
      wicket_type: null,
      dismissed_player: null,
      commentary: "Played for 0.",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
    };

    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{
          id: demoMatchId,
          slug: "demo",
          status: "live",
          current_innings: 3,
          overs_limit: 1,
          score: {},
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [newBall] })
      .mockResolvedValueOnce({
        rows: Array.from({ length: 6 }, () => ({
          runs_off_bat: 0,
          extras: 0,
          is_legal: true,
          wicket_type: null,
        })),
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await simulateMatchBall("demo");

    expect(queryMock.mock.calls[5][1][2]).toBe("completed");
    expect(releaseMock).toHaveBeenCalledOnce();
  });
});
