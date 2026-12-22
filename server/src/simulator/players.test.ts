import { describe, expect, it } from "vitest";
import {
  FALCONS_PLAYERS,
  getNextDeliveryPlayers,
  getTeamsForInnings,
  TIGERS_PLAYERS,
  type DeliveryPlayerHistory,
} from "./players.js";

function historyBall(
  overrides: Partial<DeliveryPlayerHistory> = {},
): DeliveryPlayerHistory {
  return {
    over_number: 1,
    ball_in_over: 1,
    runs_off_bat: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: null,
    non_striker: null,
    bowler: null,
    ...overrides,
  };
}

describe("demo player assignment", () => {
  it("uses eleven distinct fictional players and alternates batting teams by innings", () => {
    expect(TIGERS_PLAYERS).toHaveLength(11);
    expect(new Set(TIGERS_PLAYERS).size).toBe(11);
    expect(FALCONS_PLAYERS).toHaveLength(11);
    expect(new Set(FALCONS_PLAYERS).size).toBe(11);
    expect(getTeamsForInnings(1)).toEqual({
      batting: TIGERS_PLAYERS,
      bowling: FALCONS_PLAYERS,
    });
    expect(getTeamsForInnings(2)).toEqual({
      batting: FALCONS_PLAYERS,
      bowling: TIGERS_PLAYERS,
    });
  });

  it("restores strike from stored balls and tolerates old rows without player names", () => {
    const assignment = getNextDeliveryPlayers(
      [historyBall({ runs_off_bat: 1 })],
      1,
    );

    expect(assignment).toEqual({
      striker: TIGERS_PLAYERS[1],
      nonStriker: TIGERS_PLAYERS[0],
      bowler: FALCONS_PLAYERS[0],
      overNumber: 1,
      ballInOver: 2,
    });
  });

  it("replaces a dismissed striker with the next unused batter", () => {
    const assignment = getNextDeliveryPlayers(
      [
        historyBall({
          wicket_type: "bowled",
          dismissed_player: TIGERS_PLAYERS[0],
          striker: TIGERS_PLAYERS[0],
          non_striker: TIGERS_PLAYERS[1],
        }),
      ],
      1,
    );

    expect(assignment.striker).toBe(TIGERS_PLAYERS[2]);
    expect(assignment.nonStriker).toBe(TIGERS_PLAYERS[1]);
  });

  it("swaps strike at the end of an over and avoids consecutive-over bowlers", () => {
    const history = Array.from({ length: 6 }, (_, index) =>
      historyBall({
        ball_in_over: index + 1,
        bowler: FALCONS_PLAYERS[0],
      }),
    );
    const assignment = getNextDeliveryPlayers(history, 1);

    expect(assignment.striker).toBe(TIGERS_PLAYERS[1]);
    expect(assignment.nonStriker).toBe(TIGERS_PLAYERS[0]);
    expect(assignment.bowler).toBe(FALCONS_PLAYERS[1]);
    expect(assignment.overNumber).toBe(2);
    expect(assignment.ballInOver).toBe(1);
  });

  it("keeps the existing bowler for the rest of the same over", () => {
    const assignment = getNextDeliveryPlayers(
      [
        historyBall({ bowler: FALCONS_PLAYERS[0] }),
        historyBall({
          ball_in_over: 2,
          bowler: FALCONS_PLAYERS[2],
        }),
      ],
      1,
    );

    expect(assignment.bowler).toBe(FALCONS_PLAYERS[2]);
    expect(assignment.ballInOver).toBe(3);
  });
});
