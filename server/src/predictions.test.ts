import { describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";
import {
  pointsForPredictedBucketAndRuns,
  scorePredictionsAfterDelivery,
} from "./predictions.js";

describe("prediction scoring", () => {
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
