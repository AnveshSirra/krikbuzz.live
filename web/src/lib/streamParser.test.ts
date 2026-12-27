import { describe, expect, it } from "vitest";
import {
  applyCommentaryPatch,
  getBallChipMeta,
  getCurrentOverBalls,
  mergeDelivery,
  parseStreamFrame,
} from "./streamParser";
import type { BallDelivery } from "../types/match";

function makeBallFrame(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "ball",
    id: "ball-1",
    seq: 42,
    match_id: "demo",
    innings: 1,
    over_number: 3,
    ball_in_over: 2,
    runs_off_bat: 4,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: "Arjun Rao",
    non_striker: "Kabir Sen",
    bowler: "Dev Malhotra",
    commentary: "Played for 4.",
    created_at: "2026-01-01T00:00:00.000Z",
    scorecard: {
      runs: 24,
      wickets: 1,
      legalBalls: 14,
      overs: "2.2",
      runRate: 10.28,
    },
    ...overrides,
  });
}

describe("streamParser", () => {
  it("parses valid backend ball payloads and ignores non-JSON or malformed frames", () => {
    expect(parseStreamFrame("")).toBeNull();
    expect(parseStreamFrame("not json at all")).toBeNull();
    expect(parseStreamFrame("123")).toBeNull();
    expect(parseStreamFrame("[]")).toBeNull();
    expect(parseStreamFrame(JSON.stringify({ type: "ball" }))).toBeNull();
    expect(parseStreamFrame(JSON.stringify({ type: "chat:message", message: {} }))).toBeNull();

    expect(parseStreamFrame(JSON.stringify({
      type: "chat:message",
      message: {
        id: "chat-1",
        matchId: "demo",
        userId: "user-1",
        userName: "Demo Fan",
        body: "Good shot",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    }))).toMatchObject({ kind: "chatMessage", message: { id: "chat-1", body: "Good shot" } });
    expect(parseStreamFrame(JSON.stringify({
      type: "chat:deleted",
      matchId: "demo",
      messageId: "chat-1",
    }))).toEqual({ kind: "chatDeleted", matchId: "demo", messageId: "chat-1" });

    const parsed = parseStreamFrame(makeBallFrame());
    expect(parsed?.kind).toBe("ball");
    if (parsed?.kind === "ball") {
      expect(parsed.ball).toMatchObject({
        key: "seq:42",
        seq: 42,
        match_id: "demo",
        innings: 1,
        over_number: 3,
        ball_in_over: 2,
        runs_off_bat: 4,
        extras: 0,
        striker: "Arjun Rao",
        bowler: "Dev Malhotra",
      });
      expect(parsed.scorecard).toMatchObject({ runs: 24, wickets: 1, overs: "2.2" });
    }
  });

  it("handles summary/scoreboard payloads safely", () => {
    const nested = parseStreamFrame(
      JSON.stringify({
        type: "scoreboard",
        match_id: "demo",
        scorecard: { runs: 88, wickets: 3, overs: "10.4", runRate: 8.25 },
      }),
    );
    expect(nested).toEqual({
      kind: "scorecard",
      matchId: "demo",
      scorecard: { runs: 88, wickets: 3, overs: "10.4", runRate: 8.25 },
    });

    const flat = parseStreamFrame(JSON.stringify({ runs: 12, wickets: 0, overs: "1.3" }));
    expect(flat).toEqual({
      kind: "scorecard",
      matchId: null,
      scorecard: { runs: 12, wickets: 0, overs: "1.3" },
    });
  });

  it("deduplicates by seq and by deterministic fallback key when seq is missing", () => {
    let list: BallDelivery[] = [];
    const b1 = parseStreamFrame(makeBallFrame({ seq: 10, id: "a" }));
    const b1Dup = parseStreamFrame(makeBallFrame({ seq: 10, id: "a", commentary: "Updated." }));
    if (b1?.kind !== "ball" || b1Dup?.kind !== "ball") throw new Error("expected balls");

    list = mergeDelivery(list, b1.ball).deliveries;
    const second = mergeDelivery(list, b1Dup.ball);
    expect(second.inserted).toBe(false);
    expect(second.deliveries).toHaveLength(1);
    expect(second.deliveries[0]!.commentary).toBe("Updated.");

    const noSeqA = parseStreamFrame(makeBallFrame({ seq: null, id: null, over_number: 4, ball_in_over: 1 }));
    const noSeqADup = parseStreamFrame(makeBallFrame({ seq: null, id: null, over_number: 4, ball_in_over: 1 }));
    if (noSeqA?.kind !== "ball" || noSeqADup?.kind !== "ball") throw new Error("expected balls");

    list = mergeDelivery(list, noSeqA.ball).deliveries;
    const dupRes = mergeDelivery(list, noSeqADup.ball);
    expect(dupRes.inserted).toBe(false);
    expect(dupRes.deliveries).toHaveLength(2);
  });

  it("patches live commentary frames in place without altering seq or duplicating", () => {
    const parsed = parseStreamFrame(makeBallFrame({ id: "del-9", seq: 9, commentary: "Played for 4." }));
    const patch = parseStreamFrame(
      JSON.stringify({
        type: "commentary",
        match_id: "demo",
        seq: 9,
        id: "del-9",
        commentary: "Crunched through extra cover for four!",
      }),
    );
    if (parsed?.kind !== "ball" || patch?.kind !== "commentary") throw new Error("invalid fixtures");

    const updated = applyCommentaryPatch([parsed.ball], patch.patch);
    expect(updated).toHaveLength(1);
    expect(updated[0]!.seq).toBe(9);
    expect(updated[0]!.commentary).toBe("Crunched through extra cover for four!");
    expect(updated[0]!.commentaryUpdated).toBe(true);
  });

  it("handles high innings (e.g. 101) and multi-ball overs (.7, .9) cleanly", () => {
    const frames = [
      makeBallFrame({ id: "b1", seq: 1001, innings: 101, over_number: 4, ball_in_over: 1, runs_off_bat: 1 }),
      makeBallFrame({ id: "b2", seq: 1002, innings: 101, over_number: 4, ball_in_over: 2, runs_off_bat: 0, extras: 1, is_legal: false, commentary: "Wide." }),
      makeBallFrame({ id: "b3", seq: 1003, innings: 101, over_number: 4, ball_in_over: 7, runs_off_bat: 6 }),
      makeBallFrame({ id: "b4", seq: 1004, innings: 101, over_number: 4, ball_in_over: 9, runs_off_bat: 0, wicket_type: "bowled", dismissed_player: "Arjun Rao" }),
    ];

    let list: BallDelivery[] = [];
    for (const raw of frames) {
      const parsed = parseStreamFrame(raw);
      if (parsed?.kind === "ball") {
        list = mergeDelivery(list, parsed.ball).deliveries;
      }
    }

    expect(list[0]!.innings).toBe(101);
    expect(list[0]!.ball_in_over).toBe(9);

    const currentOver = getCurrentOverBalls(list);
    expect(currentOver?.innings).toBe(101);
    expect(currentOver?.overNumber).toBe(4);
    expect(currentOver?.balls.map((b) => b.ball_in_over)).toEqual([1, 2, 7, 9]);
    expect(currentOver?.balls.map((b) => getBallChipMeta(b).label)).toEqual(["1", "Wd", "6", "W"]);
  });
});
