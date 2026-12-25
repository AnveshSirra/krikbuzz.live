import { pool } from "../db/pool.js";
import { computeScorecard, scorecardFromTotals, type Scorecard } from "../scorecard.js";

export interface MatchContextMatchRow {
  id: string;
  slug: string;
  title: string;
  team_a: string;
  team_b: string;
  venue: string;
  status: string;
  current_innings: number;
  overs_limit: number;
}

export interface MatchContextDeliveryRow {
  id: string;
  seq: number;
  match_id: string;
  innings: number;
  over_number: number;
  ball_in_over: number;
  runs_off_bat: number;
  extras: number;
  is_legal: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  striker: string | null;
  non_striker: string | null;
  bowler: string | null;
  commentary: string | null;
}

export interface InningsScorecardSummary extends Scorecard {
  innings: number;
}

export interface BattingSummary {
  player: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  dismissals: number;
}

export interface BowlingSummary {
  player: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
}

export interface WicketSummary {
  innings: number;
  overBall: string;
  dismissedPlayer: string | null;
  wicketType: string;
  bowler: string | null;
}

export interface RecentDeliverySummary {
  innings: number;
  overBall: string;
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  runsOffBat: number;
  extras: number;
  isLegal: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary: string | null;
}

export interface MatchContext {
  match: {
    id: string;
    slug: string;
    title: string;
    teamA: string;
    teamB: string;
    venue: string;
    status: string;
    currentInnings: number;
    oversLimit: number;
  };
  currentScorecard: Scorecard;
  inningsScorecards: InningsScorecardSummary[];
  batting: BattingSummary[];
  bowling: BowlingSummary[];
  wickets: WicketSummary[];
  recentDeliveries: RecentDeliverySummary[];
}

export type MatchContextQuery = (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }>;

const RECENT_DELIVERIES_LIMIT = 10;
const BOWLER_CREDITED_WICKET_TYPES = new Set([
  "bowled",
  "caught",
  "caught and bowled",
  "hit wicket",
  "lbw",
  "stumped",
]);

function roundRunRate(value: number): number {
  return Number(value.toFixed(2));
}

function normalizeScorecard(scorecard: Scorecard): Scorecard {
  return {
    ...scorecard,
    runRate: roundRunRate(scorecard.runRate),
  };
}

function formatOversFromBalls(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function buildMatchContext(
  match: MatchContextMatchRow,
  deliveries: readonly MatchContextDeliveryRow[],
): MatchContext {
  const orderedDeliveries = [...deliveries].sort((left, right) => left.seq - right.seq);
  const deliveriesByInnings = new Map<number, MatchContextDeliveryRow[]>();
  const battingMap = new Map<string, BattingSummary>();
  const bowlingMap = new Map<string, BowlingSummary>();
  const wickets: WicketSummary[] = [];

  const getOrCreateBatter = (player: string): BattingSummary => {
    let entry = battingMap.get(player);
    if (!entry) {
      entry = {
        player,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        dismissals: 0,
      };
      battingMap.set(player, entry);
    }
    return entry;
  };

  const getOrCreateBowler = (player: string): BowlingSummary => {
    let entry = bowlingMap.get(player);
    if (!entry) {
      entry = {
        player,
        legalBalls: 0,
        overs: "0.0",
        runsConceded: 0,
        wickets: 0,
      };
      bowlingMap.set(player, entry);
    }
    return entry;
  };

  for (const delivery of orderedDeliveries) {
    const inningsList = deliveriesByInnings.get(delivery.innings) ?? [];
    inningsList.push(delivery);
    deliveriesByInnings.set(delivery.innings, inningsList);

    if (delivery.striker) {
      const batter = getOrCreateBatter(delivery.striker);
      batter.runs += delivery.runs_off_bat;
      if (delivery.is_legal) {
        batter.ballsFaced += 1;
      }
      if (delivery.runs_off_bat === 4) {
        batter.fours += 1;
      } else if (delivery.runs_off_bat === 6) {
        batter.sixes += 1;
      }
    }

    if (delivery.wicket_type !== null) {
      const dismissedName = delivery.dismissed_player ?? delivery.striker;
      if (dismissedName) {
        const batter = getOrCreateBatter(dismissedName);
        batter.dismissals += 1;
      }

      wickets.push({
        innings: delivery.innings,
        overBall: `${delivery.over_number}.${delivery.ball_in_over}`,
        dismissedPlayer: delivery.dismissed_player,
        wicketType: delivery.wicket_type,
        bowler: delivery.bowler,
      });
    }

    if (delivery.bowler) {
      const bowler = getOrCreateBowler(delivery.bowler);
      if (delivery.is_legal) {
        bowler.legalBalls += 1;
      }
      bowler.runsConceded += delivery.runs_off_bat + delivery.extras;
      if (
        delivery.wicket_type !== null &&
        BOWLER_CREDITED_WICKET_TYPES.has(delivery.wicket_type.trim().toLowerCase())
      ) {
        bowler.wickets += 1;
      }
    }
  }

  if (!deliveriesByInnings.has(match.current_innings)) {
    deliveriesByInnings.set(match.current_innings, []);
  }

  const inningsScorecards: InningsScorecardSummary[] = [...deliveriesByInnings.entries()]
    .sort(([left], [right]) => left - right)
    .map(([innings, inningsDeliveries]) => {
      const scorecard = inningsDeliveries.length === 0
        ? scorecardFromTotals(0, 0, 0)
        : computeScorecard(
            inningsDeliveries.map((delivery) => ({
              runs_bat: delivery.runs_off_bat,
              runs_extras: delivery.extras,
              is_legal: delivery.is_legal,
              is_wicket: delivery.wicket_type !== null,
            })),
          );
      return {
        innings,
        ...normalizeScorecard(scorecard),
      };
    });

  const currentInningsSummary =
    inningsScorecards.find((entry) => entry.innings === match.current_innings) ??
    { innings: match.current_innings, ...scorecardFromTotals(0, 0, 0) };
  const currentScorecard: Scorecard = {
    runs: currentInningsSummary.runs,
    wickets: currentInningsSummary.wickets,
    legalBalls: currentInningsSummary.legalBalls,
    overs: currentInningsSummary.overs,
    runRate: currentInningsSummary.runRate,
  };

  const batting = [...battingMap.values()].sort(
    (left, right) =>
      right.runs - left.runs ||
      left.ballsFaced - right.ballsFaced ||
      left.player.localeCompare(right.player),
  );

  const bowling = [...bowlingMap.values()]
    .map((entry) => ({
      ...entry,
      overs: formatOversFromBalls(entry.legalBalls),
    }))
    .sort(
      (left, right) =>
        right.wickets - left.wickets ||
        left.runsConceded - right.runsConceded ||
        right.legalBalls - left.legalBalls ||
        left.player.localeCompare(right.player),
    );

  const recentDeliveries: RecentDeliverySummary[] = orderedDeliveries
    .slice(-RECENT_DELIVERIES_LIMIT)
    .map((delivery) => ({
      innings: delivery.innings,
      overBall: `${delivery.over_number}.${delivery.ball_in_over}`,
      striker: delivery.striker,
      nonStriker: delivery.non_striker,
      bowler: delivery.bowler,
      runsOffBat: delivery.runs_off_bat,
      extras: delivery.extras,
      isLegal: delivery.is_legal,
      wicketType: delivery.wicket_type,
      dismissedPlayer: delivery.dismissed_player,
      commentary: delivery.commentary,
    }));

  return {
    match: {
      id: match.slug === "demo" ? "demo" : match.id,
      slug: match.slug,
      title: match.title,
      teamA: match.team_a,
      teamB: match.team_b,
      venue: match.venue,
      status: match.status,
      currentInnings: match.current_innings,
      oversLimit: match.overs_limit,
    },
    currentScorecard,
    inningsScorecards,
    batting,
    bowling,
    wickets,
    recentDeliveries,
  };
}

export async function loadMatchContext(
  matchIdentifier: string,
  query: MatchContextQuery = (sql, values) => pool.query(sql, values),
): Promise<MatchContext | null> {
  const matchResult = await query(
    `SELECT id, slug, title, team_a, team_b, venue, status, current_innings, overs_limit
     FROM matches
     WHERE id::text = $1 OR slug = $1
     ORDER BY (id::text = $1) DESC
     LIMIT 1`,
    [matchIdentifier],
  );
  const match = matchResult.rows[0] as MatchContextMatchRow | undefined;
  if (!match) {
    return null;
  }

  const deliveriesResult = await query(
    `SELECT id, seq, match_id, innings, over_number, ball_in_over, runs_off_bat, extras,
            is_legal, wicket_type, dismissed_player, striker, non_striker, bowler, commentary
     FROM deliveries
     WHERE match_id = $1
     ORDER BY seq ASC`,
    [match.id],
  );
  const deliveries = deliveriesResult.rows as MatchContextDeliveryRow[];

  return buildMatchContext(match, deliveries);
}
