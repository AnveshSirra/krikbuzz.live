import { describe, expect, it } from "vitest";
import { computeScorecard, type Delivery } from "./scorecard.js";

function delivery(
  runsBat = 0,
  runsExtras = 0,
  isLegal = true,
  isWicket = false,
): Delivery {
  return {
    runs_bat: runsBat,
    runs_extras: runsExtras,
    is_legal: isLegal,
    is_wicket: isWicket,
  };
}

describe("computeScorecard", () => {
  it("computes normal balls and a partial over", () => {
    const scorecard = computeScorecard([
      delivery(1),
      delivery(4),
      delivery(0),
      delivery(2),
    ]);

    expect(scorecard).toEqual({
      runs: 7,
      wickets: 0,
      legalBalls: 4,
      overs: "0.4",
      runRate: 10.5,
    });
  });

  it("does not count wides or no-balls as legal balls", () => {
    const scorecard = computeScorecard([
      delivery(0, 1, false),
      delivery(1, 1, false),
      delivery(2),
      delivery(4),
    ]);

    expect(scorecard).toEqual({
      runs: 9,
      wickets: 0,
      legalBalls: 2,
      overs: "0.2",
      runRate: 27,
    });
  });

  it("counts wickets independently from runs and legal balls", () => {
    const scorecard = computeScorecard([
      delivery(0, 0, true, true),
      delivery(1),
    ]);

    expect(scorecard).toEqual({
      runs: 1,
      wickets: 1,
      legalBalls: 2,
      overs: "0.2",
      runRate: 3,
    });
  });

  it("formats an exact over without a remainder", () => {
    const scorecard = computeScorecard(Array.from({ length: 6 }, () => delivery(1)));

    expect(scorecard.overs).toBe("1.0");
    expect(scorecard.legalBalls).toBe(6);
    expect(scorecard.runs).toBe(6);
  });

  it("formats partial overs and more than one completed over", () => {
    const scorecard = computeScorecard(Array.from({ length: 8 }, () => delivery(1)));

    expect(scorecard.overs).toBe("1.2");
    expect(scorecard.legalBalls).toBe(8);
  });

  it("returns zero for all cricket values when there are zero legal balls", () => {
    const scorecard = computeScorecard([
      delivery(0, 1, false),
      delivery(0, 1, false),
    ]);

    expect(scorecard).toEqual({
      runs: 2,
      wickets: 0,
      legalBalls: 0,
      overs: "0.0",
      runRate: 0,
    });
  });
});
