import { fromBallDeliveries } from "../engines/deliveryAdapter";
import { replayDeliveries } from "../engines/stateMachine";
import type { BallDelivery } from "../types/match";
import type { CanonicalDelivery, MatchMetadata, MatchSnapshot } from "../types/cricket";

export interface LiveMatchDetails {
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  status: string;
  oversLimit: number;
}

export function createLiveMetadata(
  matchId: string,
  details?: LiveMatchDetails | null,
): MatchMetadata {
  return {
    id: matchId,
    mode: "live",
    status: details?.status === "completed" ? "completed" : "live",
    title: details?.title ?? "",
    competition: "",
    season: "",
    matchNumber: "",
    date: "",
    venue: details?.venue ?? "",
    city: "",
    oversLimit: details?.oversLimit ?? 20,
    teams: [
      { id: "team-a", name: details?.teamA ?? "", shortName: details?.teamA ?? "", captain: "", wicketKeeper: "", color: "#009270" },
      { id: "team-b", name: details?.teamB ?? "", shortName: details?.teamB ?? "", captain: "", wicketKeeper: "", color: "#009270" },
    ],
    toss: { winner: "", decision: "bat" },
    result: { winner: "", margin: "", summary: "" },
    playerOfTheMatch: "",
    squads: {},
    battingLineups: {},
    impactPlayers: [],
  };
}

export function buildLiveSnapshot(
  deliveries: readonly BallDelivery[],
  matchId: string,
  details?: LiveMatchDetails | null,
): { canonical: CanonicalDelivery[]; snapshot: MatchSnapshot } {
  const metadata = createLiveMetadata(matchId, details);
  const all = fromBallDeliveries(deliveries, matchId);
  // The demo loops forever, so score only the innings being played now.
  const initialInnings = all.reduce((latest, delivery) => Math.max(latest, delivery.innings), 1);
  const canonical = all.filter((delivery) => delivery.innings === initialInnings);

  return {
    canonical,
    snapshot: replayDeliveries(metadata, canonical, undefined, {
      initialInnings,
    }),
  };
}

export function toBallDeliveries(
  canonical: readonly CanonicalDelivery[],
): BallDelivery[] {
  return canonical
    .slice()
    .reverse()
    .map((delivery) => ({
      key: delivery.id,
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
}
