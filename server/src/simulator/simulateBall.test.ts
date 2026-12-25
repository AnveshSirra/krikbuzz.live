import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { connectMock, poolQueryMock, queryMock, releaseMock } = vi.hoisted(() => ({
  connectMock: vi.fn(),
  poolQueryMock: vi.fn(),
  queryMock: vi.fn(),
  releaseMock: vi.fn(),
}));

vi.mock("../db/pool.js", () => ({
  pool: { connect: connectMock, query: poolQueryMock },
}));

import { createOutcome, simulateMatchBall } from "./simulateBall.js";
import { FALCONS_PLAYERS, TIGERS_PLAYERS } from "./players.js";
import {
  subscribeToCommentaryUpdates,
  subscribeToCommittedBalls,
} from "../realtime/ballPublisher.js";

const demoMatchId = "00000000-0000-4000-8000-000000000001";
const originalGeminiApiKey = process.env.GEMINI_API_KEY;
const originalEnableAiCommentary = process.env.ENABLE_AI_COMMENTARY;

beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.ENABLE_AI_COMMENTARY;
  connectMock.mockResolvedValue({ query: queryMock, release: releaseMock });
  poolQueryMock.mockResolvedValue({ rows: [{ id: demoMatchId }] });
});

afterEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.ENABLE_AI_COMMENTARY;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

afterAll(() => {
  if (originalGeminiApiKey === undefined) {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = originalGeminiApiKey;
  }
  if (originalEnableAiCommentary === undefined) {
    delete process.env.ENABLE_AI_COMMENTARY;
  } else {
    process.env.ENABLE_AI_COMMENTARY = originalEnableAiCommentary;
  }
});

describe("simulateMatchBall", () => {
  it("records a bowled wicket against the real striker with impossible runs excluded", async () => {
    const newBall = {
      id: "00000000-0000-4000-8000-000000000004",
      seq: 1,
      match_id: demoMatchId,
      innings: 1,
      over_number: 1,
      ball_in_over: 1,
      runs_off_bat: 0,
      extras: 0,
      is_legal: true,
      wicket_type: "bowled",
      dismissed_player: TIGERS_PLAYERS[0],
      striker: TIGERS_PLAYERS[0],
      non_striker: TIGERS_PLAYERS[1],
      bowler: FALCONS_PLAYERS[0],
      commentary: "Bowled! A wicket falls.",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
    };

    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{
          id: demoMatchId,
          slug: "demo",
          status: "live",
          current_innings: 1,
          overs_limit: 20,
          score: {},
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [newBall] })
      .mockResolvedValueOnce({
        rows: [{ runs_off_bat: 0, extras: 0, is_legal: true, wicket_type: "bowled" }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const published = vi.fn();
    const unsubscribe = subscribeToCommittedBalls(published);
    const rolls = [10, 0, 0];
    const result = await simulateMatchBall("demo", () => rolls.shift() ?? 0);
    unsubscribe();

    expect(result.ball).toMatchObject({
      match_id: "demo",
      runs_off_bat: 0,
      extras: 0,
      is_legal: true,
      wicket_type: "bowled",
      dismissed_player: TIGERS_PLAYERS[0],
      striker: TIGERS_PLAYERS[0],
      bowler: FALCONS_PLAYERS[0],
    });
    expect(queryMock.mock.calls[3][1].slice(4)).toEqual([
      0,
      0,
      true,
      "bowled",
      TIGERS_PLAYERS[0],
      TIGERS_PLAYERS[0],
      TIGERS_PLAYERS[1],
      FALCONS_PLAYERS[0],
      "Bowled! A wicket falls.",
    ]);
    expect(queryMock.mock.calls.at(-1)?.[0]).toBe("COMMIT");
    expect(published).toHaveBeenCalledOnce();
    expect(queryMock.mock.invocationCallOrder.at(-1))
      .toBeLessThan(published.mock.invocationCallOrder[0]);
  });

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
      striker: FALCONS_PLAYERS[0],
      non_striker: FALCONS_PLAYERS[1],
      bowler: TIGERS_PLAYERS[0],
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

    expect(result.ball).toEqual({ ...newBall, match_id: "demo" });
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
    expect(queryMock.mock.calls[4][1].slice(9, 12)).toEqual([
      FALCONS_PLAYERS[0],
      FALCONS_PLAYERS[1],
      TIGERS_PLAYERS[0],
    ]);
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

  it("creates a legal zero-run bowled wicket with matching commentary", () => {
    const rolls = [10, 0, 0];
    const outcome = createOutcome(() => rolls.shift() ?? 0);

    expect(outcome).toEqual({
      runsOffBat: 0,
      extras: 0,
      isLegal: true,
      wicketType: "bowled",
      commentary: "Bowled! A wicket falls.",
    });
  });

  it.each([
    [0, "Wide."],
    [7, "No ball."],
  ])("never creates a bowled wicket on an extra (roll %s)", (roll, commentary) => {
    const outcome = createOutcome(() => roll);

    expect(outcome).toMatchObject({
      runsOffBat: 0,
      extras: 1,
      isLegal: false,
      wicketType: null,
      commentary,
    });
  });

  it("keeps normal-ball commentary consistent with bat runs", () => {
    const rolls = [10, 4, 99];
    const outcome = createOutcome(() => rolls.shift() ?? 0);

    expect(outcome).toMatchObject({
      runsOffBat: 3,
      extras: 0,
      isLegal: true,
      wicketType: null,
      commentary: "Played for 3.",
    });
  });

  it("commits and publishes the ball without waiting for AI commentary, then persists and broadcasts it", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    let releaseFetch!: (response: Response) => void;
    const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => {
      releaseFetch = resolve;
    }));
    vi.stubGlobal("fetch", fetchMock);

    const newBall = {
      id: "00000000-0000-4000-8000-000000000010",
      seq: 5,
      match_id: demoMatchId,
      innings: 1,
      over_number: 1,
      ball_in_over: 1,
      runs_off_bat: 4,
      extras: 0,
      is_legal: true,
      wicket_type: null,
      dismissed_player: null,
      striker: TIGERS_PLAYERS[0],
      non_striker: TIGERS_PLAYERS[1],
      bowler: FALCONS_PLAYERS[0],
      commentary: "Played for 4.",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
    };

    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{
          id: demoMatchId,
          slug: "demo",
          status: "live",
          current_innings: 1,
          overs_limit: 20,
          score: {},
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [newBall] })
      .mockResolvedValueOnce({
        rows: [{ runs_off_bat: 4, extras: 0, is_legal: true, wicket_type: null }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    poolQueryMock
      .mockResolvedValueOnce({ rows: [{ id: demoMatchId }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const order: string[] = [];
    const unsubscribeBall = subscribeToCommittedBalls(() => {
      order.push("ball");
    });
    const commentaryPublished = new Promise<Record<string, unknown>>((resolve) => {
      const unsubscribeCommentary = subscribeToCommentaryUpdates((matchId, publicMatchId, update) => {
        order.push("commentary");
        expect(matchId).toBe(demoMatchId);
        expect(publicMatchId).toBe("demo");
        unsubscribeCommentary();
        resolve(update as unknown as Record<string, unknown>);
      });
    });

    const rolls = [10, 5, 99];
    const result = await simulateMatchBall("demo", () => rolls.shift() ?? 0);
    unsubscribeBall();

    expect(result.ball.commentary).toBe("Played for 4.");
    expect(order).toEqual(["ball"]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(poolQueryMock).toHaveBeenCalledTimes(1);

    releaseFetch(new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [{ text: "Raced away to the boundary for four!" }],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));

    const update = await commentaryPublished;
    expect(order).toEqual(["ball", "commentary"]);
    expect(update).toEqual({
      type: "commentary",
      match_id: "demo",
      seq: 5,
      id: newBall.id,
      commentary: "Raced away to the boundary for four!",
    });
    expect(poolQueryMock).toHaveBeenNthCalledWith(
      2,
      "UPDATE deliveries SET commentary = $2 WHERE id = $1",
      [newBall.id, "Raced away to the boundary for four!"],
    );
  });
});
