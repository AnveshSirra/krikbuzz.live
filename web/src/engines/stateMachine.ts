import { formatOvers } from "./format";
import { InningsLedger, computeRunRateMetrics } from "./scorecard";
import { MatchEventLog } from "./events";
import type {
  CanonicalDelivery,
  InningsSnapshot,
  MatchEvent,
  MatchMetadata,
  MatchSnapshot,
  RunRateChaseMetrics,
} from "../types/cricket";

export interface DeliveryTransition {
  delivery: CanonicalDelivery;
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  metrics: RunRateChaseMetrics;
  inningsCompleted: boolean;
  matchCompleted: boolean;
  activeInnings: number;
}

export interface DeliveryMachineState {
  activeInnings: number;
  firstInningsRuns: number | null;
  target: number | null;
  matchCompleted: boolean;
  status: MatchMetadata["status"];
  deliveriesApplied: number;
  snapshots: InningsSnapshot[];
  events: MatchEvent[];
}

export interface ReplayOptions {
  initialInnings?: number;
}

export class DeliveryStateMachine {
  readonly metadata: MatchMetadata;
  private readonly initialInnings: number;
  private ledgers = new Map<number, InningsLedger>();
  private readonly eventLog: MatchEventLog;
  private readonly deliveries: CanonicalDelivery[] = [];
  private activeInnings: number;
  private firstInningsRuns: number | null = null;
  private target: number | null = null;
  private matchCompleted = false;
  private lastResultSummary = "";

  constructor(metadata: MatchMetadata, initialInnings = 1) {
    if (!Number.isInteger(initialInnings) || initialInnings < 1) {
      throw new Error("Initial innings must be a positive integer.");
    }
    this.metadata = metadata;
    this.initialInnings = initialInnings;
    this.activeInnings = initialInnings;
    this.eventLog = new MatchEventLog(metadata);
    this.ensureLedger(initialInnings);
  }

  private ensureLedger(innings: number): InningsLedger {
    let ledger = this.ledgers.get(innings);
    if (!ledger) {
      ledger = new InningsLedger({
        innings,
        battingTeamId: this.metadata.teams[(innings - 1) % 2]!.id,
        bowlingTeamId: this.metadata.teams[innings % 2]!.id,
        oversLimit: this.metadata.oversLimit,
        squads: this.metadata.squads,
        battingLineup: this.metadata.battingLineups[this.metadata.teams[(innings - 1) % 2]!.id] ?? [],
        impactPlayers: this.metadata.impactPlayers,
      });
      this.ledgers.set(innings, ledger);
    }
    return ledger;
  }

  private currentTarget(innings: number): number | null {
    return innings > 1 ? this.target : null;
  }

  step(delivery: CanonicalDelivery): DeliveryTransition {
    if (this.matchCompleted) {
      throw new Error("Cannot apply a delivery after the match is complete.");
    }
    if (delivery.innings !== this.activeInnings) {
      throw new Error(
        `Out-of-order innings: expected ${this.activeInnings}, received ${delivery.innings}.`,
      );
    }

    const ledger = this.ensureLedger(delivery.innings);
    ledger.applyDelivery(delivery);
    this.deliveries.push(delivery);

    const snapshot = ledger.getSnapshot(this.currentTarget(ledger.innings));
    this.eventLog.ingest(delivery, snapshot);

    const maxBalls = this.metadata.oversLimit * 6;
    const reachedOverLimit = ledger.legalBalls >= maxBalls;
    const reachedAllOut = ledger.wickets >= 10;
    const chasedTarget =
      ledger.innings > 1 && this.target !== null && ledger.runs >= this.target;
    const inningsCompleted = reachedOverLimit || reachedAllOut || chasedTarget;
    let matchCompleted = false;

    if (inningsCompleted) {
      ledger.status = "completed";
      this.eventLog.recordInningsEnd(
        ledger.innings,
        snapshot,
        delivery.timestamp,
        delivery.seq,
      );

      if (ledger.innings === 1) {
        this.firstInningsRuns = ledger.runs;
        this.target = ledger.runs + 1;
        this.activeInnings = 2;
        this.ensureLedger(2);
      } else {
        matchCompleted = true;
        this.matchCompleted = true;
        this.lastResultSummary = this.buildResultSummary();
        this.eventLog.recordResult(
          this.lastResultSummary,
          delivery.timestamp,
          delivery.seq,
        );
      }
    }

    return {
      delivery,
      innings: ledger.innings,
      runs: ledger.runs,
      wickets: ledger.wickets,
      legalBalls: ledger.legalBalls,
      overs: formatOvers(ledger.legalBalls),
      metrics: computeRunRateMetrics(
        ledger.innings,
        ledger.runs,
        ledger.wickets,
        ledger.legalBalls,
        this.metadata.oversLimit,
        this.currentTarget(ledger.innings),
      ),
      inningsCompleted,
      matchCompleted,
      activeInnings: this.activeInnings,
    };
  }

  private buildResultSummary(): string {
    if (this.firstInningsRuns === null) return this.metadata.result.summary;
    const chase = this.ledgers.get(2);
    if (!chase) return this.metadata.result.summary;
    if (chase.runs >= this.firstInningsRuns + 1) {
      const wicketsLeft = 10 - chase.wickets;
      return `${this.metadata.teams[1]!.shortName} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
    }
    const margin = this.firstInningsRuns - chase.runs;
    return `${this.metadata.teams[0]!.shortName} won by ${margin} run${margin === 1 ? "" : "s"}`;
  }

  getState(): DeliveryMachineState {
    const snapshots = [...this.ledgers.entries()]
      .sort(([a], [b]) => a - b)
      .map(([innings, ledger]) => {
        const snapshot = ledger.getSnapshot(this.currentTarget(innings));
        if (this.matchCompleted || (innings === 2 && ledger.status === "completed")) {
          snapshot.status = "completed";
        } else if (innings < this.activeInnings) {
          snapshot.status = "completed";
        } else if (innings > this.activeInnings) {
          snapshot.status = "upcoming";
        }
        return snapshot;
      });

    return {
      activeInnings: this.activeInnings,
      firstInningsRuns: this.firstInningsRuns,
      target: this.target,
      matchCompleted: this.matchCompleted,
      status: this.matchCompleted
        ? "completed"
        : this.deliveries.length === 0
          ? "scheduled"
          : "live",
      deliveriesApplied: this.deliveries.length,
      snapshots,
      events: this.eventLog.getEvents(),
    };
  }

  getSnapshot(): MatchSnapshot {
    const state = this.getState();
    return {
      metadata: this.metadata,
      innings: state.snapshots,
      activeInnings: state.activeInnings,
      deliveries: this.deliveries.slice(),
      events: state.events,
      target: state.target,
      resultSummary: state.matchCompleted ? this.lastResultSummary : this.metadata.result.summary,
      generatedAt: new Date().toISOString(),
    };
  }

  reset(): void {
    this.ledgers = new Map();
    this.deliveries.length = 0;
    this.activeInnings = this.initialInnings;
    this.firstInningsRuns = null;
    this.target = null;
    this.matchCompleted = false;
    this.lastResultSummary = "";
    this.eventLog.reset();
    this.ensureLedger(this.initialInnings);
  }
}

export function replayDeliveries(
  metadata: MatchMetadata,
  deliveries: readonly CanonicalDelivery[],
  throughIndex?: number,
  options: ReplayOptions = {},
): MatchSnapshot {
  const machine = new DeliveryStateMachine(metadata, options.initialInnings);
  const limit = throughIndex === undefined ? deliveries.length : Math.max(0, Math.min(throughIndex, deliveries.length));
  for (let index = 0; index < limit; index += 1) {
    machine.step(deliveries[index]!);
  }
  return machine.getSnapshot();
}
