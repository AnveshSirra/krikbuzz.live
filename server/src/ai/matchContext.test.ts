import { describe, expect, it, vi } from "vitest";
import {
  buildMatchContext,
  loadMatchContext,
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
  current_innings: 2,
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

describe("matchContext", () => {
  it("computes multi-innings scorecards, batting/bowling figures, wides/no-balls, wickets, and recent deliveries", () => {
    const deliveries: MatchContextDeliveryRow[] = [
      // Innings 1: 4 + 1(wide) + 6 + W + 2 + 1(no-ball) + 4 = 18 runs, 1 wicket, 5 legal balls
      makeDelivery(1, { innings: 1, over_number: 1, ball_in_over: 1, runs_off_bat: 4, striker: "Arjun Rao", bowler: "Dev Malhotra" }),
      makeDelivery(2, { innings: 1, over_number: 1, ball_in_over: 2, runs_off_bat: 0, extras: 1, is_legal: false, striker: "Arjun Rao", bowler: "Dev Malhotra", commentary: "Wide." }),
      makeDelivery(3, { innings: 1, over_number: 1, ball_in_over: 2, runs_off_bat: 6, striker: "Arjun Rao", bowler: "Dev Malhotra" }),
      makeDelivery(4, { innings: 1, over_number: 1, ball_in_over: 3, runs_off_bat: 0, wicket_type: "bowled", dismissed_player: "Arjun Rao", striker: "Arjun Rao", bowler: "Dev Malhotra", commentary: "Bowled!" }),
      makeDelivery(5, { innings: 1, over_number: 1, ball_in_over: 4, runs_off_bat: 2, striker: "Kabir Sen", bowler: "Dev Malhotra" }),
      makeDelivery(6, { innings: 1, over_number: 1, ball_in_over: 5, runs_off_bat: 0, extras: 1, is_legal: false, striker: "Kabir Sen", bowler: "Dev Malhotra", commentary: "No ball." }),
      makeDelivery(7, { innings: 1, over_number: 1, ball_in_over: 5, runs_off_bat: 4, striker: "Kabir Sen", bowler: "Dev Malhotra" }),
      // Innings 2: 6 balls (1.0 over), 10 runs, 1 wicket
      makeDelivery(8, { innings: 2, over_number: 1, ball_in_over: 1, runs_off_bat: 1, striker: "Rohan Nair", non_striker: "Vikram Das", bowler: "Samir Khan" }),
      makeDelivery(9, { innings: 2, over_number: 1, ball_in_over: 2, runs_off_bat: 4, striker: "Vikram Das", non_striker: "Rohan Nair", bowler: "Samir Khan" }),
      makeDelivery(10, { innings: 2, over_number: 1, ball_in_over: 3, runs_off_bat: 0, striker: "Vikram Das", non_striker: "Rohan Nair", bowler: "Samir Khan" }),
      makeDelivery(11, { innings: 2, over_number: 1, ball_in_over: 4, runs_off_bat: 3, striker: "Vikram Das", non_striker: "Rohan Nair", bowler: "Samir Khan" }),
      makeDelivery(12, { innings: 2, over_number: 1, ball_in_over: 5, runs_off_bat: 0, wicket_type: "caught", dismissed_player: "Rohan Nair", striker: "Rohan Nair", non_striker: "Vikram Das", bowler: "Samir Khan", commentary: "Caught!" }),
      makeDelivery(13, { innings: 2, over_number: 1, ball_in_over: 6, runs_off_bat: 2, striker: "Meera Iyer", non_striker: "Vikram Das", bowler: "Samir Khan" }),
    ];

    const context = buildMatchContext(demoMatch, deliveries);

    expect(context.match).toEqual({
      id: "demo",
      slug: "demo",
      title: "Tigers vs Falcons",
      teamA: "Tigers",
      teamB: "Falcons",
      venue: "National Stadium",
      status: "live",
      currentInnings: 2,
      oversLimit: 20,
    });

    expect(context.inningsScorecards).toEqual([
      { innings: 1, runs: 18, wickets: 1, legalBalls: 5, overs: "0.5", runRate: 21.6 },
      { innings: 2, runs: 10, wickets: 1, legalBalls: 6, overs: "1.0", runRate: 10 },
    ]);
    expect(context.currentScorecard).toEqual({
      runs: 10,
      wickets: 1,
      legalBalls: 6,
      overs: "1.0",
      runRate: 10,
    });

    expect(context.batting).toEqual([
      { player: "Arjun Rao", runs: 10, ballsFaced: 3, fours: 1, sixes: 1, dismissals: 1 },
      { player: "Vikram Das", runs: 7, ballsFaced: 3, fours: 1, sixes: 0, dismissals: 0 },
      { player: "Kabir Sen", runs: 6, ballsFaced: 2, fours: 1, sixes: 0, dismissals: 0 },
      { player: "Meera Iyer", runs: 2, ballsFaced: 1, fours: 0, sixes: 0, dismissals: 0 },
      { player: "Rohan Nair", runs: 1, ballsFaced: 2, fours: 0, sixes: 0, dismissals: 1 },
    ]);

    expect(context.bowling).toEqual([
      { player: "Samir Khan", legalBalls: 6, overs: "1.0", runsConceded: 10, wickets: 1 },
      { player: "Dev Malhotra", legalBalls: 5, overs: "0.5", runsConceded: 18, wickets: 1 },
    ]);

    expect(context.wickets).toEqual([
      { innings: 1, overBall: "1.3", dismissedPlayer: "Arjun Rao", wicketType: "bowled", bowler: "Dev Malhotra" },
      { innings: 2, overBall: "1.5", dismissedPlayer: "Rohan Nair", wicketType: "caught", bowler: "Samir Khan" },
    ]);

    // Last 10 balls out of 13 (seq 4..13)
    expect(context.recentDeliveries).toHaveLength(10);
    expect(context.recentDeliveries[0]).toMatchObject({ innings: 1, overBall: "1.3", wicketType: "bowled" });
    expect(context.recentDeliveries[9]).toMatchObject({ innings: 2, overBall: "1.6", striker: "Meera Iyer", runsOffBat: 2 });
    expect(buildMatchContext(demoMatch, [...deliveries].reverse())).toEqual(context);
  });

  it("includes an empty current innings scorecard when no deliveries exist yet", () => {
    const context = buildMatchContext({ ...demoMatch, current_innings: 1, slug: "test-match" }, []);

    expect(context.match.id).toBe(demoMatch.id);
    expect(context.currentScorecard).toEqual({
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: "0.0",
      runRate: 0,
    });
    expect(context.inningsScorecards).toEqual([
      { innings: 1, runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 },
    ]);
    expect(context.batting).toEqual([]);
    expect(context.bowling).toEqual([]);
    expect(context.wickets).toEqual([]);
    expect(context.recentDeliveries).toEqual([]);
  });

  it("counts a run out as a team wicket but not as a bowler wicket", () => {
    const context = buildMatchContext(
      { ...demoMatch, current_innings: 1, slug: "test-match" },
      [makeDelivery(1, { wicket_type: "run out", dismissed_player: "Arjun Rao" })],
    );

    expect(context.currentScorecard.wickets).toBe(1);
    expect(context.wickets).toHaveLength(1);
    expect(context.bowling[0]?.wickets).toBe(0);
  });

  it("resolves matches by UUID or demo slug and returns null when missing", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [demoMatch] })
      .mockResolvedValueOnce({ rows: [makeDelivery(1, { innings: 2, runs_off_bat: 4 })] });

    expect(await loadMatchContext("missing", query)).toBeNull();

    const context = await loadMatchContext("demo", query);
    expect(context?.match.id).toBe("demo");
    expect(context?.currentScorecard.runs).toBe(4);
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/WHERE id::text = \$1 OR slug = \$1/i),
      ["demo"],
    );
    expect(query).toHaveBeenNthCalledWith(
      3,
      expect.stringMatching(/ORDER BY seq ASC/i),
      [demoMatch.id],
    );
  });
});
