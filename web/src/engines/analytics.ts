import { clamp, formatOvers, round2 } from "./format";
import type {
  AnalyticsSnapshot,
  BatterHandedness,
  CanonicalDelivery,
  MatchPhaseName,
  MatchSnapshot,
  OverAggregate,
  PhaseAggregate,
  PitchLength,
  ScoringBreakdown,
  ScoringBreakdownSlice,
  SpatialControlMetrics,
  TopBatter,
  TopBowler,
  WagonWheelSector,
} from "../types/cricket";

const PITCH_LENGTH_KEYS: readonly PitchLength[] = ["FT", "Y", "F", "G", "SG", "S"];
const HANDEDNESS_KEYS: readonly BatterHandedness[] = ["RHB", "LHB"];
const SECTOR_LABELS = [
  "Fine leg",
  "Square leg",
  "Mid-wicket",
  "Long-on",
  "Long-off",
  "Extra cover",
  "Point",
  "Third man",
];

export type BatterSortKey = "runs" | "strikeRate" | "sixes" | "fours";
export type BowlerSortKey = "wickets" | "economy" | "dotBalls";

export function computeScoringBreakdown(deliveries: readonly CanonicalDelivery[]): ScoringBreakdown {
  const buckets = new Map<string, { label: string; count: number; runs: number }>([
    ["dot", { label: "Dot balls", count: 0, runs: 0 }],
    ["1s", { label: "Singles", count: 0, runs: 0 }],
    ["2s", { label: "Doubles", count: 0, runs: 0 }],
    ["3s", { label: "Triples", count: 0, runs: 0 }],
    ["4s", { label: "Fours", count: 0, runs: 0 }],
    ["6s", { label: "Sixes", count: 0, runs: 0 }],
    ["extras", { label: "Extras", count: 0, runs: 0 }],
  ]);

  let totalRuns = 0;
  for (const delivery of deliveries) {
    totalRuns += delivery.totalRuns;
    const key =
      delivery.extras.total > 0
        ? "extras"
        : delivery.runsOffBat === 0
          ? "dot"
          : delivery.runsOffBat <= 6
            ? `${delivery.runsOffBat}s`
            : "extras";
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.runs += delivery.totalRuns;
    }
  }

  const totalDeliveries = deliveries.length;
  const slices: ScoringBreakdownSlice[] = [...buckets.entries()].map(([key, value]) => ({
    key,
    label: value.label,
    count: value.count,
    runs: value.runs,
    percentage: totalDeliveries === 0 ? 0 : round2((value.count / totalDeliveries) * 100),
  }));

  const dotCount = buckets.get("dot")!.count;
  const extrasBucket = buckets.get("extras")!;
  const boundaries = buckets.get("4s")!.count + buckets.get("6s")!.count;

  return {
    totalDeliveries,
    totalRuns,
    slices,
    boundaries,
    dotPercent: totalDeliveries === 0 ? 0 : round2((dotCount / totalDeliveries) * 100),
    boundaryPercent: totalDeliveries === 0 ? 0 : round2((boundaries / totalDeliveries) * 100),
    extrasPercent: totalDeliveries === 0 ? 0 : round2((extrasBucket.count / totalDeliveries) * 100),
  };
}

export function computeOverByOver(
  deliveries: readonly CanonicalDelivery[],
  oversLimit = 20,
): OverAggregate[] {
  const overs: OverAggregate[] = Array.from({ length: oversLimit }, (_, index) => ({
    over: index + 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    dots: 0,
    fours: 0,
    sixes: 0,
    extras: 0,
    cumulativeRuns: 0,
    cumulativeWickets: 0,
    runRate: 0,
  }));

  for (const delivery of deliveries) {
    const bucket = overs[delivery.overNumber - 1];
    if (!bucket) continue;
    bucket.runs += delivery.totalRuns;
    bucket.extras += delivery.extras.total;
    if (delivery.wicket) bucket.wickets += 1;
    if (delivery.isLegal) {
      bucket.legalBalls += 1;
      if (delivery.runsOffBat === 0 && delivery.extras.total === 0) bucket.dots += 1;
    }
    if (delivery.runsOffBat === 4) bucket.fours += 1;
    if (delivery.runsOffBat === 6) bucket.sixes += 1;
  }

  let cumulativeRuns = 0;
  let cumulativeWickets = 0;
  let cumulativeBalls = 0;
  for (const over of overs) {
    cumulativeRuns += over.runs;
    cumulativeWickets += over.wickets;
    cumulativeBalls += over.legalBalls;
    over.cumulativeRuns = cumulativeRuns;
    over.cumulativeWickets = cumulativeWickets;
    over.runRate = cumulativeBalls === 0 ? 0 : round2((cumulativeRuns / cumulativeBalls) * 6);
  }
  return overs;
}

export function phaseForOver(overNumber: number): MatchPhaseName {
  if (overNumber <= 6) return "powerplay";
  if (overNumber <= 15) return "middle";
  return "death";
}

export function computePhaseAggregates(
  deliveries: readonly CanonicalDelivery[],
  oversLimit = 20,
): PhaseAggregate[] {
  const definitions: { phase: MatchPhaseName; label: string; startOver: number; endOver: number }[] = [
    { phase: "powerplay", label: "Powerplay (1–6)", startOver: 1, endOver: Math.min(6, oversLimit) },
    { phase: "middle", label: "Middle (7–15)", startOver: 7, endOver: Math.min(15, oversLimit) },
    { phase: "death", label: "Death (16–20)", startOver: 16, endOver: oversLimit },
  ];

  return definitions.map((definition) => {
    const phaseDeliveries = deliveries.filter(
      (delivery) =>
        delivery.overNumber >= definition.startOver && delivery.overNumber <= definition.endOver,
    );
    const total = phaseDeliveries.length;
    const runs = phaseDeliveries.reduce((sum, delivery) => sum + delivery.totalRuns, 0);
    const wickets = phaseDeliveries.filter((delivery) => delivery.wicket !== null).length;
    const legalBalls = phaseDeliveries.filter((delivery) => delivery.isLegal).length;
    const dotBalls = phaseDeliveries.filter(
      (delivery) => delivery.isLegal && delivery.runsOffBat === 0 && delivery.extras.total === 0,
    ).length;
    const boundaries = phaseDeliveries.filter(
      (delivery) => delivery.runsOffBat === 4 || delivery.runsOffBat === 6,
    ).length;

    return {
      ...definition,
      runs,
      wickets,
      legalBalls,
      dotBalls,
      boundaries,
      runRate: legalBalls === 0 ? 0 : round2((runs / legalBalls) * 6),
      dotPercent: total === 0 ? 0 : round2((dotBalls / total) * 100),
      boundaryPercent: total === 0 ? 0 : round2((boundaries / total) * 100),
    };
  });
}

export function rankTopPerformers(snapshot: MatchSnapshot): {
  batters: TopBatter[];
  bowlers: TopBowler[];
} {
  const batterMap = new Map<string, TopBatter>();
  const bowlerMap = new Map<string, TopBowler>();

  for (const innings of snapshot.innings) {
    for (const batter of innings.batting) {
      const key = `${innings.battingTeamId}:${batter.name}`;
      const existing = batterMap.get(key);
      if (existing) {
        existing.runs += batter.runs;
        existing.balls += batter.balls;
        existing.fours += batter.fours;
        existing.sixes += batter.sixes;
      } else {
        batterMap.set(key, {
          name: batter.name,
          teamId: innings.battingTeamId,
          runs: batter.runs,
          balls: batter.balls,
          fours: batter.fours,
          sixes: batter.sixes,
          strikeRate: batter.strikeRate,
          innings: innings.innings,
        });
      }
    }
    for (const bowler of innings.bowling) {
      const key = `${innings.bowlingTeamId}:${bowler.name}`;
      const existing = bowlerMap.get(key);
      if (existing) {
        existing.wickets += bowler.wickets;
        existing.runs += bowler.runs;
        existing.legalBalls += bowler.legalBalls;
        existing.dotBalls += bowler.dotBalls;
        existing.maidens += bowler.maidens;
      } else {
        bowlerMap.set(key, {
          name: bowler.name,
          teamId: innings.bowlingTeamId,
          wickets: bowler.wickets,
          runs: bowler.runs,
          overs: bowler.overs,
          legalBalls: bowler.legalBalls,
          economy: bowler.economy,
          dotBalls: bowler.dotBalls,
          maidens: bowler.maidens,
          innings: innings.innings,
        });
      }
    }
  }

  const batters = [...batterMap.values()]
    .map((batter) => ({ ...batter, strikeRate: round2(batter.balls === 0 ? 0 : (batter.runs / batter.balls) * 100) }))
    .sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate || a.name.localeCompare(b.name));

  const bowlers = [...bowlerMap.values()]
    .map((bowler) => ({
      ...bowler,
      overs: formatOvers(bowler.legalBalls),
      economy: round2(bowler.legalBalls === 0 ? 0 : (bowler.runs / bowler.legalBalls) * 6),
    }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy || a.name.localeCompare(b.name));

  return { batters, bowlers };
}

export function sortBatters(batters: readonly TopBatter[], key: BatterSortKey): TopBatter[] {
  const comparison: Record<BatterSortKey, (a: TopBatter, b: TopBatter) => number> = {
    runs: (a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate,
    strikeRate: (a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs,
    sixes: (a, b) => b.sixes - a.sixes || b.runs - a.runs,
    fours: (a, b) => b.fours - a.fours || b.runs - a.runs,
  };
  return batters.slice().sort(comparison[key]);
}

export function sortBowlers(bowlers: readonly TopBowler[], key: BowlerSortKey): TopBowler[] {
  const comparison: Record<BowlerSortKey, (a: TopBowler, b: TopBowler) => number> = {
    wickets: (a, b) => b.wickets - a.wickets || a.economy - b.economy,
    economy: (a, b) => a.economy - b.economy || b.wickets - a.wickets,
    dotBalls: (a, b) => b.dotBalls - a.dotBalls || b.wickets - a.wickets,
  };
  return bowlers.slice().sort(comparison[key]);
}

export function mapSpatialTelemetry(deliveries: readonly CanonicalDelivery[]): SpatialControlMetrics {
  const pitchLengths = Object.fromEntries(PITCH_LENGTH_KEYS.map((key) => [key, 0])) as Record<PitchLength, number>;
  const handedness = Object.fromEntries(HANDEDNESS_KEYS.map((key) => [key, 0])) as Record<BatterHandedness, number>;
  const sectorRuns = new Array<number>(8).fill(0);
  const sectorBalls = new Array<number>(8).fill(0);
  const normalizedCoordinates: { x: number; y: number }[] = [];

  let controlSum = 0;
  let powerSum = 0;
  let recorded = 0;
  let fallbacks = 0;

  for (const delivery of deliveries) {
    const telemetry = delivery.telemetry;
    const pitchLength = telemetry.pitchLength;
    if (pitchLength && pitchLength in pitchLengths) {
      pitchLengths[pitchLength] += 1;
    }
    const hand = telemetry.handedness;
    if (hand && hand in handedness) {
      handedness[hand] += 1;
    }
    controlSum += clamp(telemetry.controlPercent, 0, 100);
    powerSum += clamp(telemetry.powerPercent ?? 0, 0, 100);

    const raw = telemetry.coordinates;
    const x = raw ? clamp(raw.x, 0, 100) : clamp((Math.round(delivery.deliveryIndex * 37) % 96) + 2, 0, 100);
    const y = raw ? clamp(raw.y, 0, 100) : clamp((Math.round(delivery.deliveryIndex * 53) % 96) + 2, 0, 100);
    normalizedCoordinates.push({ x: round2(x), y: round2(y) });

    const sector = clamp(telemetry.wagonWheelSector ?? ((Math.floor((x / 100) * 8) % 8) + 1), 1, 8);
    sectorRuns[sector - 1] += delivery.runsOffBat;
    sectorBalls[sector - 1] += 1;

    if (telemetry.ballTrackingSource === "recorded") recorded += 1;
    else fallbacks += 1;
  }

  const total = deliveries.length;
  const sectors: WagonWheelSector[] = sectorRuns.map((runs, index) => ({
    sector: index + 1,
    label: SECTOR_LABELS[index]!,
    runs,
    balls: sectorBalls[index]!,
    percentage: total === 0 ? 0 : round2((sectorBalls[index]! / total) * 100),
  }));

  return {
    totalDeliveries: total,
    averageControlPercent: total === 0 ? 0 : round2(controlSum / total),
    averagePowerPercent: total === 0 ? 0 : round2(powerSum / total),
    pitchLengths,
    handedness,
    sectors,
    normalizedCoordinates,
    fallbacks,
    recorded,
  };
}

export function buildAnalyticsSnapshot(
  snapshot: MatchSnapshot,
  innings: number = snapshot.activeInnings,
  oversLimit?: number,
): AnalyticsSnapshot {
  const limit = oversLimit ?? snapshot.metadata.oversLimit;
  const selected =
    snapshot.deliveries.filter((delivery) => delivery.innings === innings).length > 0
      ? snapshot.deliveries.filter((delivery) => delivery.innings === innings)
      : snapshot.deliveries;
  const scopedSnapshot: MatchSnapshot = {
    ...snapshot,
    innings: snapshot.innings.filter((inning) => inning.innings === innings),
    deliveries: selected,
  };
  const ranked = rankTopPerformers(scopedSnapshot);

  return {
    innings,
    breakdown: computeScoringBreakdown(selected),
    overByOver: computeOverByOver(selected, limit),
    phases: computePhaseAggregates(selected, limit),
    topBatters: ranked.batters,
    topBowlers: ranked.bowlers,
    spatial: mapSpatialTelemetry(selected),
  };
}
