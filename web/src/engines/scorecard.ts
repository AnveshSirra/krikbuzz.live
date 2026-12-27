import { economy, emptyExtras, formatOvers, round2, strikeRate } from "./format";
import type {
  BatterFigures,
  BowlerFigures,
  CanonicalDelivery,
  DeliveryExtras,
  FallOfWicket,
  ImpactPlayerEntry,
  InningsExtras,
  InningsSnapshot,
  Partnership,
  RunRateChaseMetrics,
  SquadPlayer,
} from "../types/cricket";

interface MutableBatter {
  name: string;
  handedness: "RHB" | "LHB";
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: string;
  isOut: boolean;
  isImpact: boolean;
}

interface MutableBowler {
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  dotBalls: number;
  wides: number;
  noBalls: number;
  fours: number;
  sixes: number;
  overRuns: number;
  overBalls: number;
  maidens: number;
}

export function formatDismissalString(delivery: CanonicalDelivery): string {
  const wicket = delivery.wicket;
  if (!wicket) return "not out";
  if (wicket.dismissal) return wicket.dismissal;
  const bowler = delivery.bowler;
  switch (wicket.kind) {
    case "bowled":
      return `b ${bowler}`;
    case "lbw":
      return `lbw b ${bowler}`;
    case "caught":
      return wicket.fielder ? `c ${wicket.fielder} b ${bowler}` : `c b ${bowler}`;
    case "stumped":
      return `st ${wicket.fielder ?? "wk"} b ${bowler}`;
    case "run_out":
      return `run out (${wicket.fielder ?? "fielder"})`;
    case "hit_wicket":
      return `hit wicket b ${bowler}`;
    default:
      return `b ${bowler}`;
  }
}

export function computeRunRateMetrics(
  innings: number,
  runs: number,
  wickets: number,
  legalBalls: number,
  oversLimit: number,
  target: number | null,
): RunRateChaseMetrics {
  const isChase = innings > 1 && target !== null;
  const legalBallsRemaining = Math.max(0, oversLimit * 6 - legalBalls);
  const runsRequired = isChase ? Math.max(0, target! - runs) : null;
  const rrr =
    isChase && runsRequired !== null && legalBallsRemaining > 0
      ? round2((runsRequired / legalBallsRemaining) * 6)
      : isChase && runsRequired === 0
        ? 0
        : null;

  return {
    innings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    crr: legalBalls === 0 ? 0 : round2((runs / legalBalls) * 6),
    target: isChase ? target : null,
    runsRequired,
    legalBallsRemaining,
    rrr,
    isChase,
  };
}

export class InningsLedger {
  readonly innings: number;
  readonly battingTeamId: string;
  readonly bowlingTeamId: string;
  readonly oversLimit: number;

  runs = 0;
  wickets = 0;
  legalBalls = 0;
  extras: DeliveryExtras = emptyExtras();
  striker: string | null = null;
  nonStriker: string | null = null;
  currentBowler: string | null = null;
  status: InningsSnapshot["status"] = "in_progress";

  private readonly batters = new Map<string, MutableBatter>();
  private readonly bowlers = new Map<string, MutableBowler>();
  private readonly battingOrder: string[] = [];
  private readonly fallOfWickets: FallOfWicket[] = [];
  private readonly partnerships: Partnership[] = [];
  private readonly handednessByPlayer: Record<string, "RHB" | "LHB">;
  private readonly impactSet: Set<string>;
  private readonly battingLineup: readonly string[];
  private partnershipRuns = 0;
  private partnershipBalls = 0;
  private partnershipBatterOne: string | null = null;
  private partnershipBatterTwo: string | null = null;

  constructor(options: {
    innings: number;
    battingTeamId: string;
    bowlingTeamId: string;
    oversLimit: number;
    squads: Record<string, SquadPlayer[]>;
    battingLineup: readonly string[];
    impactPlayers: readonly ImpactPlayerEntry[];
  }) {
    this.innings = options.innings;
    this.battingTeamId = options.battingTeamId;
    this.bowlingTeamId = options.bowlingTeamId;
    this.oversLimit = options.oversLimit;

    this.handednessByPlayer = {};
    for (const squad of Object.values(options.squads)) {
      for (const player of squad) {
        this.handednessByPlayer[player.name] = player.handedness;
      }
    }
    this.impactSet = new Set(
      options.impactPlayers
        .filter((entry) => entry.teamId === options.battingTeamId)
        .map((entry) => entry.playerIn),
    );
    this.battingLineup = options.battingLineup;
  }

  private ensureBatter(name: string): MutableBatter {
    let batter = this.batters.get(name);
    if (!batter) {
      batter = {
        name,
        handedness: this.handednessByPlayer[name] ?? "RHB",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        dismissal: "not out",
        isOut: false,
        isImpact: this.impactSet.has(name),
      };
      this.batters.set(name, batter);
      this.battingOrder.push(name);
    }
    return batter;
  }

  private ensureBowler(name: string): MutableBowler {
    let bowler = this.bowlers.get(name);
    if (!bowler) {
      bowler = {
        name,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
        dotBalls: 0,
        wides: 0,
        noBalls: 0,
        fours: 0,
        sixes: 0,
        overRuns: 0,
        overBalls: 0,
        maidens: 0,
      };
      this.bowlers.set(name, bowler);
    }
    return bowler;
  }

  private closeBowlerOver(bowler: MutableBowler): void {
    if (bowler.overBalls === 6 && bowler.overRuns === 0) {
      bowler.maidens += 1;
    }
    bowler.overBalls = 0;
    bowler.overRuns = 0;
  }

  applyDelivery(delivery: CanonicalDelivery): void {
    const striker = delivery.striker ? this.ensureBatter(delivery.striker) : null;
    if (delivery.nonStriker) this.ensureBatter(delivery.nonStriker);
    const bowler = delivery.bowler ? this.ensureBowler(delivery.bowler) : null;

    if (!this.striker && delivery.striker) {
      this.striker = delivery.striker;
    }
    if (!this.nonStriker && delivery.nonStriker) {
      this.nonStriker = delivery.nonStriker;
    }
    if (!this.partnershipBatterOne && delivery.striker) {
      this.partnershipBatterOne = delivery.striker;
    }
    if (!this.partnershipBatterTwo && delivery.nonStriker) {
      this.partnershipBatterTwo = delivery.nonStriker;
    }
    this.currentBowler = delivery.bowler || null;

    const isWide = delivery.extraKind === "wide";
    const isNoBall = delivery.extraKind === "no_ball";
    const isLegal = delivery.isLegal && !isWide && !isNoBall;

    const chargedToBowler =
      delivery.runsOffBat +
      delivery.extras.wides +
      delivery.extras.noBalls;

    this.runs += delivery.totalRuns;
    this.extras.wides += delivery.extras.wides;
    this.extras.noBalls += delivery.extras.noBalls;
    this.extras.byes += delivery.extras.byes;
    this.extras.legByes += delivery.extras.legByes;
    this.extras.penalties += delivery.extras.penalties;
    this.extras.total += delivery.extras.total;

    if (!isWide && striker) {
      striker.balls += 1;
    }
    if (striker) {
      striker.runs += delivery.runsOffBat;
      if (delivery.runsOffBat === 4) striker.fours += 1;
      if (delivery.runsOffBat === 6) striker.sixes += 1;
    }

    if (bowler) {
      bowler.runs += chargedToBowler;
      bowler.wides += delivery.extras.wides;
      bowler.noBalls += delivery.extras.noBalls;
      if (delivery.runsOffBat === 4) bowler.fours += 1;
      if (delivery.runsOffBat === 6) bowler.sixes += 1;
    }

    if (isLegal) {
      this.legalBalls += 1;
      if (bowler) {
        bowler.legalBalls += 1;
        bowler.overBalls += 1;
        bowler.overRuns += chargedToBowler;
        if (chargedToBowler === 0 && delivery.runsOffBat === 0) {
          bowler.dotBalls += 1;
        }
      }
      this.partnershipBalls += 1;
    }

    this.partnershipRuns += delivery.totalRuns;

    const rotationRuns =
      delivery.runsOffBat + delivery.extras.byes + delivery.extras.legByes;
    if ((isLegal || isNoBall) && rotationRuns % 2 === 1) {
      const current = this.striker;
      this.striker = this.nonStriker;
      this.nonStriker = current;
    }

    if (delivery.wicket) {
      this.wickets += 1;
      const dismissedName = delivery.wicket.dismissedPlayer || delivery.striker;
      const dismissed = dismissedName ? this.ensureBatter(dismissedName) : null;
      if (dismissed) {
        dismissed.isOut = true;
        dismissed.dismissal = formatDismissalString(delivery);
      }
      if (delivery.wicket.kind !== "run_out" && delivery.wicket.kind !== "retired_hurt") {
        if (bowler) bowler.wickets += 1;
      }
      if (dismissed) {
        this.fallOfWickets.push({
          wicketNumber: this.wickets,
          batter: dismissedName,
          runs: this.runs,
          overs: formatOvers(this.legalBalls),
          legalBalls: this.legalBalls,
          dismissal: dismissed.dismissal,
          partnershipRuns: this.partnershipRuns,
          partnershipBalls: this.partnershipBalls,
        });
      }
      this.partnerships.push({
        batterOne: this.partnershipBatterOne ?? dismissedName,
        batterTwo: this.partnershipBatterTwo ?? delivery.nonStriker,
        runs: this.partnershipRuns,
        balls: this.partnershipBalls,
        wicketNumber: this.wickets,
        endedBy: dismissedName,
      });
      this.partnershipRuns = 0;
      this.partnershipBalls = 0;

      const occupied = new Set([this.striker, this.nonStriker, dismissedName]);
      const nextBatter = this.battingLineup.find(
        (name) => !occupied.has(name) && !this.batters.get(name)?.isOut,
      );
      const incoming = nextBatter ?? "";
      if (incoming) this.ensureBatter(incoming);
      if (delivery.striker === this.striker || delivery.wicket.kind !== "run_out") {
        this.striker = incoming;
      } else {
        this.nonStriker = incoming;
      }
      this.partnershipBatterOne = this.striker;
      this.partnershipBatterTwo = this.nonStriker;
    }

    if (isLegal && this.legalBalls % 6 === 0) {
      const current = this.striker;
      this.striker = this.nonStriker;
      this.nonStriker = current;
      if (bowler) this.closeBowlerOver(bowler);
    }
  }

  getSnapshot(target: number | null = null): InningsSnapshot {
    const batting: BatterFigures[] = this.battingOrder.filter(Boolean).map((name) => {
      const batter = this.batters.get(name)!;
      return {
        name: batter.name,
        handedness: batter.handedness,
        runs: batter.runs,
        balls: batter.balls,
        fours: batter.fours,
        sixes: batter.sixes,
        strikeRate: strikeRate(batter.runs, batter.balls),
        dismissal: batter.dismissal,
        isOut: batter.isOut,
        isNotOut: !batter.isOut,
        ...(batter.isImpact ? { isImpact: true } : {}),
      };
    });

    const bowling: BowlerFigures[] = [...this.bowlers.values()]
      .sort((a, b) => b.wickets - a.wickets || a.legalBalls - b.legalBalls)
      .filter((bowler) => Boolean(bowler.name))
      .map((bowler) => ({
        name: bowler.name,
        overs: formatOvers(bowler.legalBalls),
        legalBalls: bowler.legalBalls,
        maidens: bowler.maidens,
        runs: bowler.runs,
        wickets: bowler.wickets,
        economy: economy(bowler.runs, bowler.legalBalls),
        dotBalls: bowler.dotBalls,
        wides: bowler.wides,
        noBalls: bowler.noBalls,
        fours: bowler.fours,
        sixes: bowler.sixes,
      }));

    const inningsExtras: InningsExtras = { ...this.extras };
    const partnerships = this.partnerships.slice();
    if (this.striker && this.nonStriker && this.wickets < 10 && this.status === "in_progress") {
      partnerships.push({
        batterOne: this.striker,
        batterTwo: this.nonStriker,
        runs: this.partnershipRuns,
        balls: this.partnershipBalls,
        wicketNumber: null,
        endedBy: null,
      });
    }

    return {
      innings: this.innings,
      battingTeamId: this.battingTeamId,
      bowlingTeamId: this.bowlingTeamId,
      status: this.status,
      runs: this.runs,
      wickets: this.wickets,
      legalBalls: this.legalBalls,
      overs: formatOvers(this.legalBalls),
      extras: inningsExtras,
      batting,
      bowling,
      fallOfWickets: this.fallOfWickets.slice(),
      partnerships,
      striker: this.striker,
      nonStriker: this.nonStriker,
      currentBowler: this.currentBowler,
      metrics: computeRunRateMetrics(
        this.innings,
        this.runs,
        this.wickets,
        this.legalBalls,
        this.oversLimit,
        target,
      ),
    };
  }
}
