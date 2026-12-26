import { describe, expect, it, vi } from "vitest";
import { HttpError } from "../http/errors.js";
import type { GeminiGenerateContentOptions, GeminiGenerateContentResult } from "./gemini.js";
import {
  buildDeterministicInningsSummary,
  buildInningsAggregates,
  generateInningsSummary,
  hasGroundedNumbers,
  validateInningsParam,
  type InningsSummaryData,
} from "./inningsSummary.js";
import {
  buildMatchContext,
  type MatchContextDeliveryRow,
  type MatchContextMatchRow,
} from "./matchContext.js";

const demoMatch: MatchContextMatchRow = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "demo",
  title: "Tigers vs Falcons",
  team_a: "Tigers",
  team_b: "Falcons",
  venue: "National Stadium",
  status: "live",
  current_innings: 1,
  overs_limit: 20,
};

function makeDelivery(
  seq: number,
  overrides: Partial<MatchContextDeliveryRow> = {},
): MatchContextDeliveryRow {
  return {
    id: `ball-${seq}`,
    seq,
    match_id: demoMatch.id,
    innings: 1,
    over_number: 1,
    ball_in_over: seq,
    runs_off_bat: 0,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: "Arjun Rao",
    non_striker: "Kabir Sen",
    bowler: "Dev Malhotra",
    commentary: `Ball ${seq}`,
    ...overrides,
  };
}

function makeData(deliveries: MatchContextDeliveryRow[]): InningsSummaryData {
  return {
    context: buildMatchContext(demoMatch, deliveries),
    deliveries,
  };
}

const sampleDeliveries: MatchContextDeliveryRow[] = [
  makeDelivery(7, { over_number: 1, ball_in_over: 5, runs_off_bat: 4, striker: "Kabir Sen" }),
  makeDelivery(1, { over_number: 1, ball_in_over: 1, runs_off_bat: 4, striker: "Arjun Rao" }),
  makeDelivery(2, { over_number: 1, ball_in_over: 2, runs_off_bat: 0, extras: 1, is_legal: false, striker: "Arjun Rao", commentary: "Wide." }),
  makeDelivery(3, { over_number: 1, ball_in_over: 2, runs_off_bat: 6, striker: "Arjun Rao" }),
  makeDelivery(4, { over_number: 1, ball_in_over: 3, runs_off_bat: 0, wicket_type: "bowled", dismissed_player: "Arjun Rao", striker: "Arjun Rao", commentary: "Bowled!" }),
  makeDelivery(5, { over_number: 1, ball_in_over: 4, runs_off_bat: 0, striker: "Kabir Sen" }),
  makeDelivery(6, { over_number: 1, ball_in_over: 5, runs_off_bat: 0, extras: 1, is_legal: false, striker: "Kabir Sen", commentary: "No ball." }),
];

const okGemini = (text: string) =>
  vi.fn(async (_options: GeminiGenerateContentOptions): Promise<GeminiGenerateContentResult> => ({
    ok: true,
    text,
    model: "gemini-2.0-flash",
    status: 200,
  }));

describe("inningsSummary", () => {
  it("validates optional innings query values", () => {
    expect(validateInningsParam(undefined)).toBeUndefined();
    expect(validateInningsParam("")).toBeUndefined();
    expect(validateInningsParam("1")).toBe(1);
    expect(validateInningsParam("02")).toBe(2);
    expect(() => validateInningsParam("0")).toThrow(HttpError);
    expect(() => validateInningsParam("-1")).toThrow(HttpError);
    expect(() => validateInningsParam("1.5")).toThrow(HttpError);
    expect(() => validateInningsParam("abc")).toThrow(HttpError);
  });

  it("builds deterministic aggregates and highlights in sequence order", () => {
    const aggregates = buildInningsAggregates(1, sampleDeliveries);
    const summary = buildDeterministicInningsSummary(makeData(sampleDeliveries).context, aggregates);

    expect(aggregates.deliveryCount).toBe(7);
    expect(aggregates.runs).toBe(16);
    expect(aggregates.wickets).toBe(1);
    expect(aggregates.legalBalls).toBe(5);
    expect(aggregates.overs).toBe("0.5");
    expect(aggregates.runRate).toBe(19.2);
    expect(aggregates.extras).toBe(2);
    expect(aggregates.fours).toBe(2);
    expect(aggregates.sixes).toBe(1);
    expect(aggregates.dotBalls).toBe(2);
    expect(aggregates.topScorer).toEqual({ player: "Arjun Rao", runs: 10, ballsFaced: 3 });
    expect(aggregates.topBowler).toEqual({
      player: "Dev Malhotra",
      wickets: 1,
      runsConceded: 16,
      overs: "0.5",
    });
    expect(aggregates.wicketsList).toEqual([
      {
        seq: 4,
        overBall: "1.3",
        dismissedPlayer: "Arjun Rao",
        wicketType: "bowled",
        bowler: "Dev Malhotra",
      },
    ]);
    expect(aggregates.keyDeliveries.map((delivery) => delivery.seq)).toEqual([1, 2, 3, 4, 6, 7]);
    expect(summary).toContain("Tigers vs Falcons, innings 1: 16/1 in 0.5 overs");
    expect(summary).toContain("2 fours and 1 sixes");
    expect(summary).toContain("Arjun Rao (bowled, Dev Malhotra) at 1.3");
    expect(summary).toContain("Most recent key delivery (1.5): Kabir Sen scored 4");
  });

  it("returns a clear empty deterministic summary when no deliveries exist", async () => {
    const generateContent = okGemini("Invented 40/0 in 4.0 overs.");
    const result = await generateInningsSummary("demo", undefined, {
      loadData: async () => makeData([]),
      generateContent,
    });

    expect(result.summary).toBe("No deliveries have been recorded for innings 1 of Tigers vs Falcons yet.");
    expect(result.source).toBe("fallback");
    expect(result.hasDeliveries).toBe(false);
    expect(result.inningsOptions).toEqual([1]);
    expect(result.scorecard).toEqual({ runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("uses grounded Gemini text when enabled", async () => {
    const candidate =
      "Tigers vs Falcons are 16/1 after 0.5 overs in innings 1, with 2 fours and 1 sixes. " +
      "Arjun Rao top-scored with 10 runs off 3 balls before Dev Malhotra bowled him at 1.3.";
    const result = await generateInningsSummary("demo", 1, {
      loadData: async () => makeData(sampleDeliveries),
      generateContent: okGemini(candidate),
    });

    expect(result.source).toBe("gemini");
    expect(result.summary).toBe(candidate);
    expect(result.innings).toBe(1);
    expect(result.inningsOptions).toEqual([1]);
  });

  it("falls back when Gemini is unconfigured, fails, times out, or is ungrounded", async () => {
    const loadData = async () => makeData(sampleDeliveries);
    const failed: Array<GeminiGenerateContentResult> = [
      { ok: false, reason: "missing_api_key", message: "GEMINI_API_KEY is not configured." },
      { ok: false, reason: "timeout", message: "Gemini request timed out." },
      { ok: false, reason: "http_error", status: 503, message: "Gemini request failed with HTTP 503." },
    ];

    for (const failure of failed) {
      const result = await generateInningsSummary("demo", 1, {
        loadData,
        generateContent: async () => failure,
      });
      expect(result.source).toBe("fallback");
      expect(result.summary).toContain("16/1 in 0.5 overs");
    }

    const ungrounded = await generateInningsSummary("demo", 1, {
      loadData,
      generateContent: okGemini("Tigers are 57/2 in 5.3 overs at the halfway mark."),
    });
    expect(ungrounded.source).toBe("fallback");
    expect(ungrounded.summary).toContain("16/1 in 0.5 overs");
  });

  it("throws 404 for unknown matches and unavailable innings", async () => {
    await expect(
      generateInningsSummary("missing", undefined, { loadData: async () => null }),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      generateInningsSummary("demo", 3, { loadData: async () => makeData(sampleDeliveries) }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("checks grounding for numeric claims", () => {
    expect(hasGroundedNumbers("18/1 in 1.1 overs", "Tigers 18/1 in 1.1 overs")).toBe(true);
    expect(hasGroundedNumbers("18/1 in 2.2 overs", "Tigers 18/1 in 1.1 overs")).toBe(false);
    expect(hasGroundedNumbers("No wickets fell.", "No wickets fell.")).toBe(true);
  });
});
