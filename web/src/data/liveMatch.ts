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
  deliveries: readonly BallDelivery[],
  matchId: string,
): { canonical: CanonicalDelivery[]; snapshot: MatchSnapshot } {
  const metadata = createLiveMetadata(matchId);
  let canonical = fromBallDeliveries(deliveries, matchId);
  let initialInnings = canonical[0]?.innings ?? 1;

  if (initialInnings === 1 && canonical.some((delivery) => delivery.innings > 1)) {
    const firstInnings = canonical.filter((delivery) => delivery.innings === 1);
    const firstInningsBalls = firstInnings.filter((delivery) => delivery.isLegal).length;
    const firstInningsWickets = firstInnings.filter((delivery) => delivery.wicket !== null).length;
    const firstInningsComplete =
      firstInningsBalls >= metadata.oversLimit * 6 || firstInningsWickets >= 10;

    if (!firstInningsComplete) {
      initialInnings = Math.max(...canonical.map((delivery) => delivery.innings));
      canonical = canonical.filter((delivery) => delivery.innings === initialInnings);
    }
  }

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
