import { formatOvers } from "./format";
import type {
  CanonicalDelivery,
  InningsSnapshot,
  MatchEvent,
  MatchEventKind,
  MatchMetadata,
} from "../types/cricket";

export function overLabel(delivery: CanonicalDelivery): string {
  return `${delivery.overNumber}.${delivery.ballInOver}`;
}

export class MatchEventLog {
  private readonly events: MatchEvent[] = [];
  private readonly metadata: MatchMetadata;
  private readonly batterMilestones = new Set<string>();
  private readonly bowlerMilestones = new Set<string>();
  private readonly teamMilestones = new Set<string>();
  private readonly powerplayStarted = new Set<number>();
  private readonly powerplayEnded = new Set<number>();
  private readonly timeouts = new Set<number>();
  private readonly impactLogged = new Set<string>();
  private seq = 0;

  constructor(metadata: MatchMetadata) {
    this.metadata = metadata;
  }

  private push(event: Omit<MatchEvent, "id">): void {
    this.seq += 1;
    this.events.push({
      id: `${this.metadata.id}:ev:${this.seq}`,
      ...event,
    });
  }

  private teamId(innings: number): string {
    return this.metadata.teams[(innings - 1) % 2]?.id ?? this.metadata.teams[0]!.id;
  }

  private recordImpactPlayers(innings: number, over: string, seq: number, timestamp: string): void {
    for (const entry of this.metadata.impactPlayers) {
      const key = `${innings}:${entry.teamId}:${entry.playerIn}`;
      if (innings !== entry.innings || this.impactLogged.has(key)) continue;
      this.impactLogged.add(key);
      this.push({
        kind: "impact_player",
        innings,
        overLabel: over,
        teamId: entry.teamId,
        player: entry.playerIn,
        description: `Impact Player: ${entry.playerIn} in for ${entry.playerOut} (${entry.reason})`,
        seq,
        timestamp,
      });
    }
  }

  ingest(delivery: CanonicalDelivery, snapshot: InningsSnapshot): void {
    const innings = delivery.innings;
    const over = overLabel(delivery);
    const teamId = this.teamId(innings);

    if (!this.powerplayStarted.has(innings)) {
      this.powerplayStarted.add(innings);
      this.push({
        kind: "innings_start",
        innings,
        overLabel: "0.0",
        teamId,
        description: `Innings ${innings} begins — ${this.metadata.teams[(innings - 1) % 2]?.name ?? teamId} batting`,
        seq: delivery.seq,
        timestamp: delivery.timestamp,
      });
      this.push({
        kind: "powerplay",
        innings,
        overLabel: "0.1",
        teamId,
        description: "Powerplay 1 begins (overs 1–6, two fielders outside the 30-yard circle)",
        seq: delivery.seq,
        timestamp: delivery.timestamp,
      });
    }

    this.recordImpactPlayers(innings, over, delivery.seq, delivery.timestamp);

    if (delivery.isLegal && delivery.overNumber === 6 && delivery.ballInOver === 6 && !this.powerplayEnded.has(innings)) {
      this.powerplayEnded.add(innings);
      this.push({
        kind: "powerplay",
        innings,
        overLabel: over,
        teamId,
        description: `Powerplay 1 ends at ${snapshot.runs}/${snapshot.wickets} (${snapshot.overs} ov)`,
        seq: delivery.seq,
        timestamp: delivery.timestamp,
      });
    }

    if (delivery.isLegal && snapshot.legalBalls === 60 && !this.timeouts.has(innings)) {
      this.timeouts.add(innings);
      this.push({
        kind: "strategic_timeout",
        innings,
        overLabel: over,
        teamId,
        description: `Strategic timeout taken at ${snapshot.runs}/${snapshot.wickets} after 10 overs`,
        seq: delivery.seq,
        timestamp: delivery.timestamp,
      });
    }

    if (delivery.wicket) {
      const dismissed = delivery.wicket.dismissedPlayer;
      this.push({
        kind: "wicket",
        innings,
        overLabel: over,
        teamId,
        player: dismissed,
        description: `Wicket: ${dismissed} ${delivery.wicket.dismissal} at ${snapshot.runs}/${snapshot.wickets} (${snapshot.overs} ov)`,
        seq: delivery.seq,
        timestamp: delivery.timestamp,
      });
      if (delivery.wicket.review) {
        this.push({
          kind: "review",
          innings,
          overLabel: over,
          teamId,
          player: dismissed,
          description: `DRS review: umpire's call upheld for ${dismissed} ${delivery.wicket.dismissal}`,
          seq: delivery.seq,
          timestamp: delivery.timestamp,
        });
      }
    }

    for (const batter of snapshot.batting) {
      for (const threshold of [30, 50, 75, 100]) {
        const key = `${innings}:${batter.name}:bat:${threshold}`;
        if (batter.runs >= threshold && !this.batterMilestones.has(key)) {
          this.batterMilestones.add(key);
          this.push({
            kind: "milestone",
            innings,
            overLabel: over,
            teamId,
            player: batter.name,
            description: `${batter.name} reaches ${threshold} runs off ${batter.balls} balls (SR ${batter.strikeRate})`,
            seq: delivery.seq,
            timestamp: delivery.timestamp,
          });
        }
      }
    }

    for (const bowler of snapshot.bowling) {
      for (const threshold of [3, 4, 5]) {
        const key = `${innings}:${bowler.name}:bowl:${threshold}`;
        if (bowler.wickets >= threshold && !this.bowlerMilestones.has(key)) {
          this.bowlerMilestones.add(key);
          this.push({
            kind: "milestone",
            innings,
            overLabel: over,
            teamId,
            player: bowler.name,
            description: `${bowler.name} claims ${threshold} wickets (${bowler.wickets}/${bowler.runs} in ${bowler.overs} ov)`,
            seq: delivery.seq,
            timestamp: delivery.timestamp,
          });
        }
      }
    }

    for (const threshold of [50, 100, 150, 190]) {
      const key = `${innings}:team:${threshold}`;
      if (snapshot.runs >= threshold && !this.teamMilestones.has(key)) {
        this.teamMilestones.add(key);
        this.push({
          kind: "milestone",
          innings,
          overLabel: over,
          teamId,
          description: `${this.metadata.teams[(innings - 1) % 2]?.shortName ?? teamId} reaches ${threshold} runs (${snapshot.overs} ov)`,
          seq: delivery.seq,
          timestamp: delivery.timestamp,
        });
      }
    }
  }

  recordInningsEnd(innings: number, snapshot: InningsSnapshot, timestamp: string, seq: number): void {
    this.push({
      kind: "innings_end",
      innings,
      overLabel: snapshot.overs,
      teamId: this.teamId(innings),
      description: `Innings ${innings} ends at ${snapshot.runs}/${snapshot.wickets} (${snapshot.overs} ov)`,
      seq,
      timestamp,
    });
  }

  recordResult(summary: string, timestamp: string, seq: number): void {
    this.push({
      kind: "result",
      innings: this.metadata.teams.length,
      overLabel: formatOvers(120),
      description: summary,
      player: this.metadata.playerOfTheMatch,
      seq,
      timestamp,
    });
  }

  getEvents(): MatchEvent[] {
    return this.events.slice();
  }

  reset(): void {
    this.events.length = 0;
    this.batterMilestones.clear();
    this.bowlerMilestones.clear();
    this.teamMilestones.clear();
    this.powerplayStarted.clear();
    this.powerplayEnded.clear();
    this.timeouts.clear();
    this.impactLogged.clear();
    this.seq = 0;
  }
}

export function eventsByKind(events: readonly MatchEvent[], kind: MatchEventKind): MatchEvent[] {
  return events.filter((event) => event.kind === kind);
}
