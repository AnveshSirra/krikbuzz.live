import { describe, expect, it } from "vitest";
import {
  IPL_2025_FINAL_DELIVERY_COUNT,
  IPL_2025_FINAL_METADATA,
  createIpl2025FinalSnapshot,
  getIpl2025FinalDeliveries,
} from "../data/ipl2025Final";
import {
  buildAnalyticsSnapshot,
  computeOverByOver,
  computePhaseAggregates,
  computeScoringBreakdown,
  mapSpatialTelemetry,
} from "../engines/analytics";
import { fromBallDeliveries } from "../engines/deliveryAdapter";
import { MatchEventLog } from "../engines/events";
import { DeliveryStateMachine } from "../engines/stateMachine";
import { buildLiveSnapshot, toBallDeliveries } from "../data/liveMatch";
import type { BallDelivery } from "../types/match";

describe("IPL 2025 Final dataset and shared engines", () => {
  const deliveries = getIpl2025FinalDeliveries();
  const snapshot = createIpl2025FinalSnapshot();

  it("replays both innings to the exact final scorecard", () => {
    expect(deliveries).toHaveLength(IPL_2025_FINAL_DELIVERY_COUNT);
    expect(snapshot.metadata.result.summary).toBe("RCB won by 6 runs");
    expect(snapshot.target).toBe(191);
    expect(snapshot.innings).toHaveLength(2);

    const first = snapshot.innings[0]!;
    const second = snapshot.innings[1]!;
    expect(first).toMatchObject({
      battingTeamId: "rcb",
      bowlingTeamId: "pbks",
      runs: 190,
      wickets: 9,
      legalBalls: 120,
      overs: "20.0",
      status: "completed",
    });
    expect(second).toMatchObject({
      battingTeamId: "pbks",
      bowlingTeamId: "rcb",
      runs: 184,
      wickets: 7,
      legalBalls: 120,
      overs: "20.0",
      status: "completed",
    });
    expect(second.metrics).toMatchObject({
      target: 191,
      runsRequired: 7,
      legalBallsRemaining: 0,
    });
  });

  it("computes the required batter figures and dismissal strings", () => {
    const first = snapshot.innings[0]!;
    const second = snapshot.innings[1]!;

    expect(first.batting.find((batter) => batter.name === "Virat Kohli")).toMatchObject({
      runs: 43,
      balls: 35,
      dismissal: "c Iyer b Jamieson",
      isOut: true,
    });
    expect(second.batting.find((batter) => batter.name === "Shashank Singh")).toMatchObject({
      runs: 61,
      balls: 30,
      isNotOut: true,
    });
    expect(second.batting.find((batter) => batter.name === "Josh Inglis")).toMatchObject({
      runs: 39,
      balls: 23,
    });
    expect(first.fallOfWickets.some((fow) => fow.dismissal === "lbw b Jamieson")).toBe(true);
    expect(second.fallOfWickets.some((fow) => fow.dismissal === "c Livingstone b Pandya")).toBe(true);
  });

  it("computes the required bowling figures", () => {
    const first = snapshot.innings[0]!;
    const second = snapshot.innings[1]!;

    expect(first.bowling.find((bowler) => bowler.name === "Arshdeep Singh")).toMatchObject({
      wickets: 3,
      runs: 40,
      overs: "4.0",
    });
    expect(first.bowling.find((bowler) => bowler.name === "Kyle Jamieson")).toMatchObject({
      wickets: 3,
      runs: 48,
      overs: "4.0",
    });
    expect(second.bowling.find((bowler) => bowler.name === "Krunal Pandya")).toMatchObject({
      wickets: 2,
      runs: 17,
      overs: "4.0",
    });
  });

  it("tracks extras, events, and impact players", () => {
    expect(snapshot.innings[0]!.extras).toMatchObject({ wides: 8, noBalls: 2, byes: 2, legByes: 2 });
    expect(snapshot.innings[1]!.extras).toMatchObject({ wides: 4, noBalls: 1, byes: 1, legByes: 1 });
    const kinds = new Set(snapshot.events.map((event) => event.kind));
    expect(kinds.has("powerplay")).toBe(true);
    expect(kinds.has("strategic_timeout")).toBe(true);
    expect(kinds.has("milestone")).toBe(true);
    expect(kinds.has("wicket")).toBe(true);
    expect(kinds.has("impact_player")).toBe(true);
    expect(kinds.has("result")).toBe(true);
    expect(snapshot.events.some((event) => event.description.includes("Prabhsimran Singh"))).toBe(true);
    expect(snapshot.events.some((event) => event.description.includes("Suyash Sharma"))).toBe(true);
  });

  it("drives the same engines from canonical live WebSocket deliveries", () => {
    const liveBalls: BallDelivery[] = deliveries.map((delivery) => ({
      key: `seq:${delivery.seq}`,
      id: delivery.id,
      seq: delivery.seq,
      match_id: delivery.matchId,
      innings: delivery.innings,
      over_number: delivery.overNumber,
      ball_in_over: delivery.ballInOver,
      runs_off_bat: delivery.runsOffBat,
      extras: delivery.extras.total,
      is_legal: delivery.isLegal,
      wicket_type: delivery.wicket?.kind ?? null,
      dismissed_player: delivery.wicket?.dismissedPlayer ?? null,
      striker: delivery.striker,
      non_striker: delivery.nonStriker,
      bowler: delivery.bowler,
      commentary: delivery.commentary,
      commentaryUpdated: false,
      created_at: delivery.timestamp,
      scorecard: null,
    }));
    const adapted = fromBallDeliveries(liveBalls, IPL_2025_FINAL_METADATA.id);
    const machine = new DeliveryStateMachine(IPL_2025_FINAL_METADATA);
    for (const delivery of adapted) {
      machine.step(delivery);
    }
    const liveSnapshot = machine.getSnapshot();
    expect(liveSnapshot.innings[0]!.runs).toBe(snapshot.innings[0]!.runs);
    expect(liveSnapshot.innings[0]!.wickets).toBe(snapshot.innings[0]!.wickets);
    expect(liveSnapshot.innings[0]!.legalBalls).toBe(snapshot.innings[0]!.legalBalls);
  });

  it("replays live feeds that begin mid-chase or cross innings with only partial history", () => {
    const secondInningsBalls = toBallDeliveries(
      deliveries.filter((delivery) => delivery.innings === 2).slice(0, 3),
    );
    const secondOnly = buildLiveSnapshot(secondInningsBalls, IPL_2025_FINAL_METADATA.id);
    expect(secondOnly.snapshot.activeInnings).toBe(2);
    expect(secondOnly.snapshot.target).toBeNull();
    expect(secondOnly.canonical.every((delivery) => delivery.innings === 2)).toBe(true);

    const partialFirstInnings = toBallDeliveries(
      deliveries.filter((delivery) => delivery.innings === 1).slice(-3),
    );
    const mixedUnsorted = buildLiveSnapshot(
      [...secondInningsBalls, ...partialFirstInnings],
      IPL_2025_FINAL_METADATA.id,
    );
    expect(mixedUnsorted.snapshot.activeInnings).toBe(2);
    expect(mixedUnsorted.canonical).toHaveLength(secondInningsBalls.length);
    expect(mixedUnsorted.canonical.every((delivery) => delivery.innings === 2)).toBe(true);

    const strictMachine = new DeliveryStateMachine(IPL_2025_FINAL_METADATA);
    expect(() => strictMachine.step(deliveries.find((delivery) => delivery.innings === 2)!))
      .toThrow("Out-of-order innings: expected 1, received 2.");
  });

  it("computes analytics breakdown, overs, phases, and spatial telemetry", () => {
    const analytics = buildAnalyticsSnapshot(snapshot, 2);
    expect(analytics.breakdown.totalDeliveries).toBe(deliveries.filter((d) => d.innings === 2).length);
    expect(analytics.breakdown.slices.reduce((sum, slice) => sum + slice.count, 0)).toBe(
      analytics.breakdown.totalDeliveries,
    );
    const overs = computeOverByOver(deliveries.filter((d) => d.innings === 1));
    expect(overs.reduce((sum, over) => sum + over.runs, 0)).toBe(190);
    expect(overs.reduce((sum, over) => sum + over.wickets, 0)).toBe(9);
    const phases = computePhaseAggregates(deliveries.filter((d) => d.innings === 1));
    expect(phases.reduce((sum, phase) => sum + phase.runs, 0)).toBe(190);
    const spatial = mapSpatialTelemetry(deliveries);
    expect(spatial.totalDeliveries).toBe(IPL_2025_FINAL_DELIVERY_COUNT);
    expect(spatial.sectors).toHaveLength(8);
    expect(spatial.fallbacks + spatial.recorded).toBe(IPL_2025_FINAL_DELIVERY_COUNT);
    expect(analytics.topBatters[0]?.runs).toBeGreaterThanOrEqual(61);
    expect(computeScoringBreakdown(deliveries).totalRuns).toBe(374);
  });

  it("records review and milestone events through the event log", () => {
    const log = new MatchEventLog(IPL_2025_FINAL_METADATA);
    const firstInnings = deliveries.filter((delivery) => delivery.innings === 1);
    const machine = new DeliveryStateMachine(IPL_2025_FINAL_METADATA);
    for (const delivery of firstInnings) {
      machine.step(delivery);
    }
    const innings = machine.getState().snapshots[0]!;
    expect(innings.metrics.crr).toBe(9.5);
    log.ingest(firstInnings[0]!, innings);
    expect(log.getEvents().length).toBeGreaterThan(0);
  });
});
