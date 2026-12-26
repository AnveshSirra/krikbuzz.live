import { fromBallDeliveries } from "../engines/deliveryAdapter";
import { replayDeliveries } from "../engines/stateMachine";
import type { BallDelivery } from "../types/match";
import type { CanonicalDelivery, MatchMetadata, MatchSnapshot } from "../types/cricket";

const PLACEHOLDER_TEAM = {
  captain: "",
  wicketKeeper: "",
  color: "#12332a",
};

export function createLiveMetadata(matchId: string): MatchMetadata {
  return {
    id: matchId,
    mode: "live",
    status: "live",
    title: "Live Match",
    competition: "Live cricket",
    season: "",
    matchNumber: "",
    date: new Date().toISOString(),
    venue: "",
    city: "",
    oversLimit: 20,
    teams: [
      { id: "team-a", name: "Team A", shortName: "A", ...PLACEHOLDER_TEAM },
      { id: "team-b", name: "Team B", shortName: "B", ...PLACEHOLDER_TEAM },
    ],
    toss: { winner: "", decision: "bat" },
    result: { winner: "", margin: "", summary: "" },
    playerOfTheMatch: "",
    squads: { "team-a": [], "team-b": [] },
    battingLineups: { "team-a": [], "team-b": [] },
    impactPlayers: [],
  };
}

export function buildLiveSnapshot(
  deliveriesDescending: readonly BallDelivery[],
  matchId: string,
): { canonical: CanonicalDelivery[]; snapshot: MatchSnapshot } {
  const canonical = fromBallDeliveries([...deliveriesDescending].reverse(), matchId);
  return {
    canonical,
    snapshot: replayDeliveries(createLiveMetadata(matchId), canonical),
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
