import {
  HANDEDNESS,
  PITCH_LENGTHS,
  clamp,
  emptyExtras,
  round2,
  seededPick,
  seededUnit,
} from "./format";
import type { BallDelivery } from "../types/match";
import type {
  BatterHandedness,
  CanonicalDelivery,
  DeliveryExtras,
  ExtraKind,
  ShotTelemetry,
  WicketDetail,
  WicketKind,
} from "../types/cricket";

const WICKET_KINDS: readonly WicketKind[] = [
  "caught",
  "bowled",
  "lbw",
  "run_out",
  "stumped",
  "hit_wicket",
];

export function inferExtraKind(ball: Pick<BallDelivery, "extras" | "is_legal" | "commentary">): ExtraKind {
  if (ball.extras <= 0) return "none";
  const text = (ball.commentary ?? "").toLowerCase();
  if (text.includes("wide") || text.includes("wd")) return "wide";
  if (text.includes("no ball") || text.includes("no-ball") || text.includes("nb")) return "no_ball";
  if (text.includes("leg bye") || text.includes("leg-bye") || text.includes("lb")) return "leg_bye";
  if (text.includes("bye") || text.includes("b ")) return "bye";
  if (text.includes("penalt")) return "penalty";
  if (!ball.is_legal) return "wide";
  return "bye";
}

export function inferDeliveryExtras(
  ball: Pick<BallDelivery, "extras" | "is_legal" | "commentary">,
): DeliveryExtras {
  const extras = emptyExtras();
  const kind = inferExtraKind(ball);
  if (kind !== "none") {
    (extras as Record<string, number>)[kind === "no_ball" ? "noBalls" : kind === "leg_bye" ? "legByes" : kind === "wide" ? "wides" : kind === "penalty" ? "penalties" : "byes"] = ball.extras;
  }
  extras.total = ball.extras;
  return extras;
}

export function parseWicketKind(raw: string | null): WicketKind | null {
  if (!raw) return null;
  const normalized = raw.toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized.includes("caught_and_bowled") || normalized === "c_and_b") return "caught";
  if (normalized.includes("run_out") || normalized === "runout") return "run_out";
  if (normalized.includes("hit_wicket") || normalized === "hitwicket") return "hit_wicket";
  if (normalized.includes("lbw")) return "lbw";
  if (normalized.includes("stump")) return "stumped";
  if (normalized.includes("catch") || normalized.startsWith("c ") || normalized === "c") return "caught";
  if (normalized.includes("bowl") || normalized === "b") return "bowled";
  return WICKET_KINDS.includes(normalized as WicketKind) ? (normalized as WicketKind) : "bowled";
}

export function buildWicketDetail(
  ball: Pick<BallDelivery, "wicket_type" | "dismissed_player" | "bowler" | "commentary">,
): WicketDetail | null {
  const kind = parseWicketKind(ball.wicket_type);
  if (!kind) return null;
  const dismissedPlayer = ball.dismissed_player ?? "";
  const review = /review|drs|umpire call/i.test(ball.commentary ?? "");
  const text = ball.commentary ?? "";
  const fielderMatch = text.match(/\bc\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+b\b/i);
  const fielder = fielderMatch?.[1]?.trim() ?? null;

  let dismissal: string;
  if (kind === "caught") {
    dismissal = fielder && ball.bowler
      ? `c ${fielder} b ${ball.bowler}`
      : fielder
        ? `c ${fielder}`
        : ball.bowler
          ? `c b ${ball.bowler}`
          : "caught";
  } else if (kind === "lbw") {
    dismissal = ball.bowler ? `lbw b ${ball.bowler}` : "lbw";
  } else if (kind === "bowled") {
    dismissal = ball.bowler ? `b ${ball.bowler}` : "bowled";
  } else if (kind === "stumped") {
    dismissal = fielder && ball.bowler
      ? `st ${fielder} b ${ball.bowler}`
      : fielder ?? "stumped";
  } else if (kind === "run_out") {
    dismissal = fielder ? `run out (${fielder})` : "run out";
  } else {
    dismissal = ball.bowler ? `hit wicket b ${ball.bowler}` : "hit wicket";
  }

  return {
    kind,
    dismissedPlayer,
    bowler: ball.bowler,
    fielder,
    dismissal,
    ...(review ? { review: true } : {}),
  };
}

export function deterministicTelemetry(
  seedKey: string,
  runsOffBat: number,
  handednessHint?: BatterHandedness,
): ShotTelemetry {
  const pitchLength = seededPick(seedKey + ":length", PITCH_LENGTHS);
  const handedness = handednessHint ?? seededPick(seedKey + ":hand", HANDEDNESS);
  const boundary = runsOffBat >= 4;
  const control = round2(clamp(
    42 + seededUnit(seedKey + ":control") * 46 - (runsOffBat === 0 ? 18 : 0) + (boundary ? 8 : 0),
    10,
    98,
  ));
  const power = round2(clamp(
    35 + seededUnit(seedKey + ":power") * 58 + (runsOffBat === 6 ? 12 : 0) - (runsOffBat === 0 ? 14 : 0),
    10,
    99,
  ));
  const sector = (Math.floor(seededUnit(seedKey + ":sector") * 8) % 8) + 1;
  const direction = [
    "fine leg",
    "square leg",
    "mid-wicket",
    "long-on",
    "long-off",
    "extra cover",
    "point",
    "third man",
  ][sector - 1]!;
  const angle = ((sector - 1) * 45 + seededUnit(seedKey + ":angle") * 30) * (Math.PI / 180);
  const radius = runsOffBat === 0 ? 18 : boundary ? 92 : 40 + seededUnit(seedKey + ":radius") * 32;
  const sign = handedness === "RHB" ? 1 : -1;
  const x = Math.round(clamp(Math.cos(angle) * radius * sign + 50, 2, 98) * 10) / 10;
  const y = Math.round(clamp(100 - Math.sin(angle) * radius, 2, 98) * 10) / 10;

  return {
    shotType: runsOffBat === 0 ? "defensive" : boundary ? "aggressive drive" : "guided push",
    direction,
    controlPercent: control,
    powerPercent: power,
    pitchLength,
    handedness,
    coordinates: { x, y },
    wagonWheelSector: sector,
    ballTrackingSource: "deterministic_fallback",
  };
}

export function fromBallDelivery(
  ball: BallDelivery,
  deliveryIndex: number,
  handednessByPlayer?: Record<string, BatterHandedness>,
): CanonicalDelivery {
  const extras = inferDeliveryExtras(ball);
  const extraKind = inferExtraKind(ball);
  const wicket = buildWicketDetail(ball);
  const isLegal = ball.is_legal && extraKind !== "wide" && extraKind !== "no_ball";
  const id = ball.id ?? ball.key;
  const seedKey = `${ball.match_id}:${ball.seq ?? deliveryIndex}:${id}`;
  const telemetry = deterministicTelemetry(
    seedKey,
    ball.runs_off_bat,
    handednessByPlayer?.[ball.striker ?? ""],
  );

  return {
    id,
    seq: ball.seq ?? deliveryIndex,
    matchId: ball.match_id,
    innings: ball.innings,
    overNumber: ball.over_number,
    ballInOver: ball.ball_in_over,
    deliveryIndex,
    striker: ball.striker ?? "",
    nonStriker: ball.non_striker ?? "",
    bowler: ball.bowler ?? "",
    runsOffBat: ball.runs_off_bat,
    extras,
    totalRuns: ball.runs_off_bat + extras.total,
    isLegal,
    extraKind,
    wicket,
    commentary: ball.commentary ?? "",
    timestamp: ball.created_at ?? new Date(0).toISOString(),
    telemetry,
  };
}

export function fromBallDeliveries(
  balls: readonly BallDelivery[],
  matchId: string,
  handednessByPlayer?: Record<string, BatterHandedness>,
): CanonicalDelivery[] {
  const ordered = balls
    .slice()
    .sort((a, b) => {
      if (a.innings !== b.innings) return a.innings - b.innings;
      if (a.seq != null && b.seq != null && a.seq !== b.seq) {
        return a.seq - b.seq;
      }
      if (a.over_number !== b.over_number) return a.over_number - b.over_number;
      if (a.ball_in_over !== b.ball_in_over) return a.ball_in_over - b.ball_in_over;
      return (a.seq ?? 0) - (b.seq ?? 0);
    });

  return ordered.map((ball, index) =>
    fromBallDelivery({ ...ball, match_id: ball.match_id || matchId }, index + 1, handednessByPlayer),
  );
}
