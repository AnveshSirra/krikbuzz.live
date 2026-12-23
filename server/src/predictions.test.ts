import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";
const { poolQueryMock, connectMock, clientQueryMock, releaseMock } = vi.hoisted(() => ({
  poolQueryMock: vi.fn(),
  connectMock: vi.fn(),
  clientQueryMock: vi.fn(),
  releaseMock: vi.fn(),
}));

vi.mock("./db/pool.js", () => ({
  pool: { query: poolQueryMock, connect: connectMock },
}));

import {
  pointsForPredictedBucketAndRuns,
  scorePredictionsAfterDelivery,
  submitPrediction,
} from "./predictions.js";

const matchId = "00000000-0000-4000-8000-000000000001";
const userId = "00000000-0000-4000-8000-000000000002";

beforeEach(() => {
  vi.resetAllMocks();
  poolQueryMock.mockResolvedValue({ rows: [{ id: matchId, slug: "demo" }] });
  connectMock.mockResolvedValue({ query: clientQueryMock, release: releaseMock });
});

function preparePredictionTransaction(
  status: string,
  currentInnings: number,
  oversLimit: number,
  startedOvers: number[],
): void {
  clientQueryMock
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({
      rows: [{
        id: matchId,
        slug: "demo",
        status,
        current_innings: currentInnings,
        overs_limit: oversLimit,
      }],
    })
    .mockResolvedValueOnce({
      rows: startedOvers.map((over_number) => ({
        over_number,
        ball_in_over: 1,
        runs_off_bat: 0,
        extras: 0,
        is_legal: true,
        wicket_type: null,
      })),
    })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [] });
}

describe("prediction scoring", () => {
  it("accepts over 1 before the innings starts", async () => {
    preparePredictionTransaction("live", 1, 20, []);

    await expect(submitPrediction("demo", userId, 1, 1, "0-5")).resolves.toBeUndefined();
    expect(clientQueryMock.mock.calls[3][1]).toEqual([matchId, userId, 1, 1, "0-5"]);
    expect(clientQueryMock.mock.calls.at(-1)?.[0]).toBe("COMMIT");
  });

  it("accepts only over N+1 while over N is in progress", async () => {
    preparePredictionTransaction("live", 1, 20, [1, 2]);

    await expect(submitPrediction("demo", userId, 1, 3, "6-10")).resolves.toBeUndefined();

    clientQueryMock.mockReset();
    preparePredictionTransaction("live", 1, 20, [1, 2]);
    await expect(submitPrediction("demo", userId, 1, 2, "6-10"))
      .rejects.toMatchObject({ status: 409 });
    expect(clientQueryMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/INSERT INTO predictions/i),
      expect.anything(),
    );
  });

  it("targets over 1 of the next demo innings after the last over starts", async () => {
    preparePredictionTransaction("live", 4, 20, [18, 19, 20]);

    await expect(submitPrediction("demo", userId, 5, 1, "11+")).resolves.toBeUndefined();
    expect(clientQueryMock.mock.calls[3][1]).toEqual([matchId, userId, 5, 1, "11+"]);
  });

  it("targets over 1 of the next demo innings between innings", async () => {
    preparePredictionTransaction("completed", 4, 20, [1, 2, 20]);

    await expect(submitPrediction("demo", userId, 5, 1, "0-5")).resolves.toBeUndefined();
    expect(clientQueryMock.mock.calls[3][1]).toEqual([matchId, userId, 5, 1, "0-5"]);
  });

  it("does not require a database URL just to import prediction logic", () => {
    expect(pointsForPredictedBucketAndRuns("0-5", 5)).toBe(10);
  });

  it("scores 5, 6, 10 and 11 runs with exact, adjacent and wrong points", () => {
    expect(pointsForPredictedBucketAndRuns("0-5", 5)).toBe(10);
    expect(pointsForPredictedBucketAndRuns("0-5", 6)).toBe(3);
    expect(pointsForPredictedBucketAndRuns("6-10", 6)).toBe(10);
    expect(pointsForPredictedBucketAndRuns("6-10", 10)).toBe(10);
    expect(pointsForPredictedBucketAndRuns("11+", 11)).toBe(10);
    expect(pointsForPredictedBucketAndRuns("0-5", 11)).toBe(0);
  });

  it("includes extras in over runs", () => {
    expect(pointsForPredictedBucketAndRuns("11+", 10 + 1)).toBe(10);
    expect(pointsForPredictedBucketAndRuns("6-10", 10 + 1)).toBe(3);
  });

  it("scores an over at six legal balls and does not score it twice", async () => {
    const query = vi.fn();
    query
      .mockResolvedValueOnce({
        rows: Array.from({ length: 6 }, () => ({
          over_number: 1,
          ball_in_over: 1,
          runs_off_bat: 1,
          extras: 0,
          is_legal: true,
          wicket_type: null,
        })),
      })
      .mockResolvedValueOnce({
        rows: [{ id: "prediction-1", bucket: "6-10" }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [],
      });
    const client = { query } as unknown as PoolClient;

    expect(await scorePredictionsAfterDelivery(client, "match-id", 1, 1, false)).toBe(true);
    expect(query.mock.calls[2][0]).toMatch(/UPDATE predictions SET points_awarded/i);
    expect(query.mock.calls[2][1]).toEqual(["prediction-1", 10]);

    query.mockClear();
    query
      .mockResolvedValueOnce({
        rows: Array.from({ length: 6 }, () => ({
          over_number: 1,
          ball_in_over: 1,
          runs_off_bat: 1,
          extras: 0,
          is_legal: true,
          wicket_type: null,
        })),
      })
      .mockResolvedValueOnce({ rows: [] });

    expect(await scorePredictionsAfterDelivery(client, "match-id", 1, 1, false)).toBe(false);
  });

  it("scores an innings-ending mid-over and voids predictions in later unstarted overs", async () => {
    const query = vi.fn();
    query
      .mockResolvedValueOnce({
        rows: [{
          over_number: 3,
          ball_in_over: 2,
          runs_off_bat: 4,
          extras: 1,
          is_legal: true,
          wicket_type: null,
        }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "prediction-1", bucket: "6-10" }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 2 });
    const client = { query } as unknown as PoolClient;

    expect(await scorePredictionsAfterDelivery(client, "match-id", 1, 3, true)).toBe(true);
    expect(query.mock.calls[2][1]).toEqual(["prediction-1", 3]);
    expect(query.mock.calls[3][0]).toMatch(/SET points_awarded = 0/i);
  });
});
