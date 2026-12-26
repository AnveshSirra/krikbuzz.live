export type MatchMode = "live" | "completed";
export type MatchStatus = "scheduled" | "live" | "innings_break" | "completed";
export type InningsStatus = "upcoming" | "in_progress" | "completed";
export type ExtraKind = "none" | "wide" | "no_ball" | "bye" | "leg_bye" | "penalty";
export type WicketKind =
  | "caught"
  | "bowled"
  | "lbw"
  | "run_out"
  | "stumped"
  | "hit_wicket"
  | "retired_hurt";
export type BatterHandedness = "RHB" | "LHB";
export type PitchLength = "FT" | "Y" | "F" | "G" | "SG" | "S";
export type MatchPhaseName = "powerplay" | "middle" | "death";
export type MatchEventKind =
  | "innings_start"
  | "powerplay"
  | "strategic_timeout"
  | "review"
  | "milestone"
  | "wicket"
  | "impact_player"
  | "innings_end"
  | "result";

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string;
  captain: string;
  wicketKeeper: string;
  color: string;
}

export interface SquadPlayer {
  name: string;
  teamId: string;
  role: "batter" | "bowler" | "allrounder" | "wicketkeeper";
  handedness: BatterHandedness;
  bowlingStyle?: string;
  isCaptain?: boolean;
  isWicketKeeper?: boolean;
}

export interface ImpactPlayerEntry {
  teamId: string;
  playerIn: string;
  playerOut: string;
  innings: number;
  overLabel: string;
  reason: string;
}

export interface MatchMetadata {
  id: string;
  mode: MatchMode;
  status: MatchStatus;
  title: string;
  competition: string;
  season: string;
  matchNumber: string;
  date: string;
  venue: string;
  city: string;
  oversLimit: number;
  teams: [TeamInfo, TeamInfo];
  toss: { winner: string; decision: "bat" | "bowl" };
  result: { winner: string; margin: string; summary: string };
  playerOfTheMatch: string;
  squads: Record<string, SquadPlayer[]>;
  battingLineups: Record<string, string[]>;
  impactPlayers: ImpactPlayerEntry[];
}

export interface DeliveryExtras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalties: number;
  total: number;
}

export interface WicketDetail {
  kind: WicketKind;
  dismissedPlayer: string;
  bowler: string | null;
  fielder: string | null;
  dismissal: string;
  review?: boolean;
}

export interface ShotTelemetry {
  shotType: string;
  direction: string;
  controlPercent: number;
  powerPercent?: number;
  pitchLength?: PitchLength;
  handedness?: BatterHandedness;
  coordinates?: { x: number; y: number };
  wagonWheelSector?: number;
  ballTrackingSource: "recorded" | "deterministic_fallback";
}

export interface CanonicalDelivery {
  id: string;
  seq: number;
  matchId: string;
  innings: number;
  overNumber: number;
  ballInOver: number;
  deliveryIndex: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extras: DeliveryExtras;
  totalRuns: number;
  isLegal: boolean;
  extraKind: ExtraKind;
  wicket: WicketDetail | null;
  commentary: string;
  timestamp: string;
  telemetry: ShotTelemetry;
}

export interface BatterFigures {
  name: string;
  handedness: BatterHandedness;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  dismissal: string;
  isOut: boolean;
  isNotOut: boolean;
  isImpact?: boolean;
}

export interface BowlerFigures {
  name: string;
  overs: string;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  dotBalls: number;
  wides: number;
  noBalls: number;
  fours: number;
  sixes: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  batter: string;
  runs: number;
  overs: string;
  legalBalls: number;
  dismissal: string;
  partnershipRuns: number;
  partnershipBalls: number;
}

export interface Partnership {
  batterOne: string;
  batterTwo: string;
  runs: number;
  balls: number;
  wicketNumber: number | null;
  endedBy: string | null;
}

export interface InningsExtras extends DeliveryExtras {
  total: number;
}

export interface RunRateChaseMetrics {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  crr: number;
  target: number | null;
  runsRequired: number | null;
  legalBallsRemaining: number;
  rrr: number | null;
  isChase: boolean;
}

export interface InningsSnapshot {
  innings: number;
  battingTeamId: string;
  bowlingTeamId: string;
  status: InningsStatus;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  extras: InningsExtras;
  batting: BatterFigures[];
  bowling: BowlerFigures[];
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
  striker: string | null;
  nonStriker: string | null;
  currentBowler: string | null;
  metrics: RunRateChaseMetrics;
}

export interface MatchEvent {
  id: string;
  kind: MatchEventKind;
  innings: number;
  overLabel: string;
  description: string;
  teamId?: string;
  player?: string;
  seq?: number;
  timestamp?: string;
}

export interface MatchSnapshot {
  metadata: MatchMetadata;
  innings: InningsSnapshot[];
  activeInnings: number;
  deliveries: CanonicalDelivery[];
  events: MatchEvent[];
  target: number | null;
  resultSummary: string;
  generatedAt: string;
}

export interface ScoringBreakdownSlice {
  key: string;
  label: string;
  count: number;
  runs: number;
  percentage: number;
}

export interface ScoringBreakdown {
  totalDeliveries: number;
  totalRuns: number;
  slices: ScoringBreakdownSlice[];
  boundaries: number;
  dotPercent: number;
  boundaryPercent: number;
  extrasPercent: number;
}

export interface OverAggregate {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  dots: number;
  fours: number;
  sixes: number;
  extras: number;
  cumulativeRuns: number;
  cumulativeWickets: number;
  runRate: number;
}

export interface PhaseAggregate {
  phase: MatchPhaseName;
  label: string;
  startOver: number;
  endOver: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  dotBalls: number;
  boundaries: number;
  runRate: number;
  dotPercent: number;
  boundaryPercent: number;
}

export interface TopBatter {
  name: string;
  teamId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  innings: number;
}

export interface TopBowler {
  name: string;
  teamId: string;
  wickets: number;
  runs: number;
  overs: string;
  legalBalls: number;
  economy: number;
  dotBalls: number;
  maidens: number;
  innings: number;
}

export interface WagonWheelSector {
  sector: number;
  label: string;
  runs: number;
  balls: number;
  percentage: number;
}

export interface SpatialControlMetrics {
  totalDeliveries: number;
  averageControlPercent: number;
  averagePowerPercent: number;
  pitchLengths: Record<PitchLength, number>;
  handedness: Record<BatterHandedness, number>;
  sectors: WagonWheelSector[];
  normalizedCoordinates: { x: number; y: number }[];
  fallbacks: number;
  recorded: number;
}

export interface AnalyticsSnapshot {
  innings: number;
  breakdown: ScoringBreakdown;
  overByOver: OverAggregate[];
  phases: PhaseAggregate[];
  topBatters: TopBatter[];
  topBowlers: TopBowler[];
  spatial: SpatialControlMetrics;
}
