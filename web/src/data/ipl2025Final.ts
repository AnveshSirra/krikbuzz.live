import { deterministicTelemetry } from "../engines/deliveryAdapter";
import { emptyExtras, seededPick } from "../engines/format";
import { replayDeliveries } from "../engines/stateMachine";
import type {
  BatterHandedness,
  CanonicalDelivery,
  DeliveryExtras,
  ExtraKind,
  ImpactPlayerEntry,
  MatchMetadata,
  MatchSnapshot,
  SquadPlayer,
  WicketDetail,
  WicketKind,
} from "../types/cricket";

export const IPL_2025_FINAL_MATCH_ID = "ipl-2025-final-rcb-pbks";

interface OverSpec {
  bowler: string;
  balls: string[];
}

const RCB_SQUAD: SquadPlayer[] = [
  { name: "Phil Salt", teamId: "rcb", role: "wicketkeeper", handedness: "RHB", isWicketKeeper: true },
  { name: "Virat Kohli", teamId: "rcb", role: "batter", handedness: "RHB" },
  { name: "Rajat Patidar", teamId: "rcb", role: "batter", handedness: "RHB", isCaptain: true },
  { name: "Devdutt Padikkal", teamId: "rcb", role: "batter", handedness: "LHB" },
  { name: "Liam Livingstone", teamId: "rcb", role: "allrounder", handedness: "RHB", bowlingStyle: "legbreak" },
  { name: "Jitesh Sharma", teamId: "rcb", role: "wicketkeeper", handedness: "RHB", isWicketKeeper: true },
  { name: "Krunal Pandya", teamId: "rcb", role: "allrounder", handedness: "LHB", bowlingStyle: "slow left-arm orthodox" },
  { name: "Bhuvneshwar Kumar", teamId: "rcb", role: "bowler", handedness: "RHB", bowlingStyle: "medium" },
  { name: "Josh Hazlewood", teamId: "rcb", role: "bowler", handedness: "RHB", bowlingStyle: "fast-medium" },
  { name: "Yash Dayal", teamId: "rcb", role: "bowler", handedness: "LHB", bowlingStyle: "left-arm fast-medium" },
  { name: "Swapnil Singh", teamId: "rcb", role: "allrounder", handedness: "RHB", bowlingStyle: "slow left-arm orthodox" },
  { name: "Suyash Sharma", teamId: "rcb", role: "bowler", handedness: "RHB", bowlingStyle: "legbreak" },
  { name: "Tim David", teamId: "rcb", role: "batter", handedness: "RHB" },
  { name: "Rasikh Salam", teamId: "rcb", role: "bowler", handedness: "RHB", bowlingStyle: "medium-fast" },
  { name: "Manoj Bhandage", teamId: "rcb", role: "allrounder", handedness: "LHB", bowlingStyle: "medium" },
  { name: "Nuwan Thushara", teamId: "rcb", role: "bowler", handedness: "RHB", bowlingStyle: "fast" },
];

const PBKS_SQUAD: SquadPlayer[] = [
  { name: "Priyansh Arya", teamId: "pbks", role: "batter", handedness: "LHB" },
  { name: "Prabhsimran Singh", teamId: "pbks", role: "wicketkeeper", handedness: "RHB", isWicketKeeper: true },
  { name: "Josh Inglis", teamId: "pbks", role: "wicketkeeper", handedness: "RHB", isWicketKeeper: true },
  { name: "Shreyas Iyer", teamId: "pbks", role: "batter", handedness: "RHB", isCaptain: true },
  { name: "Shashank Singh", teamId: "pbks", role: "allrounder", handedness: "RHB", bowlingStyle: "medium" },
  { name: "Marcus Stoinis", teamId: "pbks", role: "allrounder", handedness: "RHB", bowlingStyle: "medium" },
  { name: "Nehal Wadhera", teamId: "pbks", role: "batter", handedness: "LHB" },
  { name: "Glenn Maxwell", teamId: "pbks", role: "allrounder", handedness: "RHB", bowlingStyle: "offbreak" },
  { name: "Marco Jansen", teamId: "pbks", role: "allrounder", handedness: "RHB", bowlingStyle: "left-arm fast-medium" },
  { name: "Yuzvendra Chahal", teamId: "pbks", role: "bowler", handedness: "RHB", bowlingStyle: "legbreak" },
  { name: "Arshdeep Singh", teamId: "pbks", role: "bowler", handedness: "LHB", bowlingStyle: "left-arm fast-medium" },
  { name: "Kyle Jamieson", teamId: "pbks", role: "bowler", handedness: "RHB", bowlingStyle: "fast-medium" },
  { name: "Harpreet Brar", teamId: "pbks", role: "bowler", handedness: "LHB", bowlingStyle: "slow left-arm orthodox" },
  { name: "Vijaykumar Vyshak", teamId: "pbks", role: "bowler", handedness: "RHB", bowlingStyle: "medium-fast" },
  { name: "Mitchell Santner", teamId: "pbks", role: "allrounder", handedness: "LHB", bowlingStyle: "slow left-arm orthodox" },
  { name: "Suryansh Shedge", teamId: "pbks", role: "allrounder", handedness: "RHB", bowlingStyle: "medium" },
];

const IMPACT_PLAYERS: ImpactPlayerEntry[] = [
  {
    teamId: "pbks",
    playerIn: "Prabhsimran Singh",
    playerOut: "Mitchell Santner",
    innings: 2,
    overLabel: "0.1",
    reason: "Impact substitution at the start of the chase",
  },
  {
    teamId: "rcb",
    playerIn: "Suyash Sharma",
    playerOut: "Swapnil Singh",
    innings: 2,
    overLabel: "5.1",
    reason: "Impact substitution before the middle overs",
  },
];

export const IPL_2025_FINAL_METADATA: MatchMetadata = {
  id: IPL_2025_FINAL_MATCH_ID,
  mode: "completed",
  status: "completed",
  title: "IPL 2025 Final (RCB vs PBKS)",
  competition: "Indian Premier League",
  season: "2025",
  matchNumber: "Final",
  date: "2025-06-03T15:30:00.000Z",
  venue: "Narendra Modi Stadium, Motera",
  city: "Ahmedabad",
  oversLimit: 20,
  teams: [
    {
      id: "rcb",
      name: "Royal Challengers Bengaluru",
      shortName: "RCB",
      captain: "Rajat Patidar",
      wicketKeeper: "Jitesh Sharma",
      color: "#e11d48",
    },
    {
      id: "pbks",
      name: "Punjab Kings",
      shortName: "PBKS",
      captain: "Shreyas Iyer",
      wicketKeeper: "Josh Inglis",
      color: "#eab308",
    },
  ],
  toss: { winner: "RCB", decision: "bat" },
  result: {
    winner: "RCB",
    margin: "6 runs",
    summary: "RCB won by 6 runs",
  },
  playerOfTheMatch: "Krunal Pandya",
  squads: { rcb: RCB_SQUAD, pbks: PBKS_SQUAD },
  battingLineups: {
    rcb: [
      "Phil Salt",
      "Virat Kohli",
      "Rajat Patidar",
      "Devdutt Padikkal",
      "Liam Livingstone",
      "Jitesh Sharma",
      "Krunal Pandya",
      "Bhuvneshwar Kumar",
      "Josh Hazlewood",
      "Yash Dayal",
      "Suyash Sharma",
    ],
    pbks: [
      "Priyansh Arya",
      "Prabhsimran Singh",
      "Josh Inglis",
      "Shreyas Iyer",
      "Shashank Singh",
      "Marcus Stoinis",
      "Nehal Wadhera",
      "Glenn Maxwell",
      "Marco Jansen",
      "Yuzvendra Chahal",
      "Arshdeep Singh",
    ],
  },
  impactPlayers: IMPACT_PLAYERS,
};

const FIRST_INNINGS_OVERS: OverSpec[] = [
  { bowler: "Arshdeep Singh", balls: ["3", "2", "1", "W:c Inglis b Arshdeep Singh", "3", "1"] },
  { bowler: "Yuzvendra Chahal", balls: ["0", "WD1", "0", "0", "0", "4", "2"] },
  { bowler: "Marco Jansen", balls: ["0", "4", "3", "WD1", "6", "1", "2"] },
  { bowler: "Harpreet Brar", balls: ["NB0", "0", "0", "0", "0", "3", "0"] },
  { bowler: "Vijaykumar Vyshak", balls: ["4", "6", "WD1", "1", "0", "0", "6"] },
  { bowler: "Kyle Jamieson", balls: ["4", "0", "0", "0", "B1", "6"] },
  { bowler: "Harpreet Brar", balls: ["0", "1", "4", "0", "2", "W:lbw b Brar"] },
  { bowler: "Yuzvendra Chahal", balls: ["0", "3", "W:st Inglis b Chahal", "3", "WD1", "0", "0"] },
  { bowler: "Kyle Jamieson", balls: ["1", "NB0", "0", "4", "W:c Iyer b Jamieson", "1", "3"] },
  { bowler: "Vijaykumar Vyshak", balls: ["2", "1", "LB1", "1", "W:c Jansen b Vyshak", "0"] },
  { bowler: "Arshdeep Singh", balls: ["4", "W:b Arshdeep Singh", "2", "1", "2", "1"] },
  { bowler: "Yuzvendra Chahal", balls: ["WD1", "3", "2", "0", "6", "0", "0"] },
  { bowler: "Harpreet Brar", balls: ["0", "0", "WD1", "3", "0", "0", "0"] },
  { bowler: "Marco Jansen", balls: ["0", "1", "1", "B1", "0", "1"] },
  { bowler: "Arshdeep Singh", balls: ["4", "2", "3", "1", "WD1", "3", "2"] },
  { bowler: "Yuzvendra Chahal", balls: ["0", "LB1", "0", "0", "1", "0"] },
  { bowler: "Kyle Jamieson", balls: ["3", "1", "6", "4", "W:c Iyer b Jamieson", "0"] },
  { bowler: "Vijaykumar Vyshak", balls: ["0", "0", "6", "WD1", "0", "3", "4"] },
  { bowler: "Arshdeep Singh", balls: ["1", "1", "W:c Brar b Arshdeep Singh", "2", "0", "0"] },
  { bowler: "Kyle Jamieson", balls: ["0", "6", "1", "4", "3", "W:lbw b Jamieson"] }
];

const SECOND_INNINGS_OVERS: OverSpec[] = [
  { bowler: "Krunal Pandya", balls: ["0", "1", "0", "0", "1", "0"] },
  { bowler: "Josh Hazlewood", balls: ["1", "0", "WD1", "0", "4", "0", "3"] },
  { bowler: "Krunal Pandya", balls: ["0", "4", "W:c Livingstone b Pandya", "0", "0", "0"] },
  { bowler: "Bhuvneshwar Kumar", balls: ["4", "WD1", "2", "2", "0", "2", "0"] },
  { bowler: "Josh Hazlewood", balls: ["6", "2", "0", "1", "W:b Hazlewood", "0"] },
  { bowler: "Suyash Sharma", balls: ["NB0", "3", "2", "0", "2", "0", "0"] },
  { bowler: "Yash Dayal", balls: ["3", "2", "2", "B1", "3", "0"] },
  { bowler: "Bhuvneshwar Kumar", balls: ["3", "1", "2", "1", "0", "2"] },
  { bowler: "Yash Dayal", balls: ["1", "WD1", "0", "4", "1", "0", "6"] },
  { bowler: "Suyash Sharma", balls: ["1", "1", "0", "3", "3", "0"] },
  { bowler: "Bhuvneshwar Kumar", balls: ["0", "4", "0", "W:c Patidar b Bhuvneshwar", "0", "3"] },
  { bowler: "Yash Dayal", balls: ["3", "4", "1", "4", "LB1", "0"] },
  { bowler: "Krunal Pandya", balls: ["1", "W:lbw b Pandya", "0", "1", "3", "0"] },
  { bowler: "Josh Hazlewood", balls: ["6", "4", "2", "1", "1", "6"] },
  { bowler: "Suyash Sharma", balls: ["2", "0", "WD1", "3", "2", "4", "3"] },
  { bowler: "Bhuvneshwar Kumar", balls: ["2", "1", "2", "4", "W:c Kohli b Bhuvneshwar", "3"] },
  { bowler: "Krunal Pandya", balls: ["3", "1", "0", "0", "1", "1"] },
  { bowler: "Suyash Sharma", balls: ["2", "2", "4", "2", "1", "W:lbw b Suyash Sharma"] },
  { bowler: "Josh Hazlewood", balls: ["1", "0", "W:b Hazlewood", "1", "2", "0"] },
  { bowler: "Swapnil Singh", balls: ["4", "2", "1", "0", "0", "0"] }
];

const KEY_COMMENTARY: Record<string, string> = {
  "1:1:4": "Arshdeep strikes early! Phil Salt picks out Inglis at deep fine leg.",
  "1:7:6": "Kohli holes out to Iyer at long-on off Jamieson; RCB lose their anchor.",
  "1:17:2": "SIX! Kohli launches Jamieson over long-on; the crowd erupts at Motera.",
  "2:3:3": "Priyansh Arya caught by Livingstone off Krunal Pandya's gentle left-arm spin.",
  "2:11:4": "Josh Inglis is caught at deep mid-wicket off Bhuvneshwar Kumar.",
  "2:13:2": "Shreyas Iyer trapped lbw by Krunal Pandya — a huge breakthrough for RCB.",
  "2:16:5": "Shashank Singh goes aerial and is caught by Kohli off Bhuvneshwar.",
  "2:19:2": "SIX from Shashank Singh keeps PBKS within reach of 191.",
  "2:20:1": "SIX! Shashank Singh launches Swapnil Singh, PBKS need 6 off the last over.",
};

const HANDEDNESS: Record<string, BatterHandedness> = Object.fromEntries(
  [...RCB_SQUAD, ...PBKS_SQUAD].map((player) => [player.name, player.handedness]),
);

function parseWicketKind(dismissal: string): WicketKind {
  if (dismissal.startsWith("c ") && dismissal.includes(" b ")) return "caught";
  if (dismissal.startsWith("st ")) return "stumped";
  if (dismissal.startsWith("lbw ")) return "lbw";
  if (dismissal.startsWith("run out")) return "run_out";
  return "bowled";
}

function parseToken(token: string): {
  runsOffBat: number;
  extras: DeliveryExtras;
  extraKind: ExtraKind;
  isLegal: boolean;
  dismissal: string | null;
} {
  const extras = emptyExtras();
  if (token.startsWith("W:")) {
    return {
      runsOffBat: 0,
      extras,
      extraKind: "none",
      isLegal: true,
      dismissal: token.slice(2),
    };
  }
  if (token.startsWith("WD")) {
    extras.wides = Number(token.slice(2)) || 1;
    extras.total = extras.wides;
    return { runsOffBat: 0, extras, extraKind: "wide", isLegal: false, dismissal: null };
  }
  if (token.startsWith("NB")) {
    extras.noBalls = 1;
    extras.total = 1;
    return {
      runsOffBat: Number(token.slice(2)) || 0,
      extras,
      extraKind: "no_ball",
      isLegal: false,
      dismissal: null,
    };
  }
  if (token.startsWith("LB")) {
    extras.legByes = Number(token.slice(2)) || 1;
    extras.total = extras.legByes;
    return { runsOffBat: 0, extras, extraKind: "leg_bye", isLegal: true, dismissal: null };
  }
  if (token.startsWith("B")) {
    extras.byes = Number(token.slice(1)) || 1;
    extras.total = extras.byes;
    return { runsOffBat: 0, extras, extraKind: "bye", isLegal: true, dismissal: null };
  }
  return {
    runsOffBat: Math.max(0, Number(token) || 0),
    extras,
    extraKind: "none",
    isLegal: true,
    dismissal: null,
  };
}

function buildCommentary(
  innings: number,
  overNumber: number,
  legalBallInOver: number,
  bowler: string,
  striker: string,
  runsOffBat: number,
  extras: DeliveryExtras,
  wicket: WicketDetail | null,
  key: string,
): string {
  const special = KEY_COMMENTARY[key];
  if (special) return special;
  if (wicket) {
    return `${bowler} to ${striker}, OUT! ${striker} ${wicket.dismissal}.`;
  }
  if (extras.wides > 0) return `Wide ball from ${bowler}, ${extras.wides} extra${extras.wides > 1 ? "s" : ""}.`;
  if (extras.noBalls > 0) return `No-ball! ${bowler} oversteps; ${runsOffBat} run${runsOffBat === 1 ? "" : "s"} off the bat plus an extra.`;
  if (extras.legByes > 0) return `${runsOffBat === 0 ? "Deflected off the pads" : "Off the pads"} for ${extras.legByes} leg-bye${extras.legByes > 1 ? "s" : ""}.`;
  if (extras.byes > 0) return `Beats the batter and the keeper, ${extras.byes} bye${extras.byes > 1 ? "s" : ""}.`;
  if (runsOffBat === 6) {
    return seededPick(`${innings}:${overNumber}:${legalBallInOver}:six`, [
      `SIX! ${striker} sends ${bowler} sailing over the rope.`,
      `Massive hit! ${striker} launches ${bowler} into the stands.`,
      `Six runs — ${striker} times ${bowler} perfectly.`,
    ]);
  }
  if (runsOffBat === 4) {
    return seededPick(`${innings}:${overNumber}:${legalBallInOver}:four`, [
      `FOUR! ${striker} finds the gap against ${bowler}.`,
      `Crisp timing from ${striker}, races away for four.`,
      `${bowler} too full and ${striker} drives it to the boundary.`,
    ]);
  }
  if (runsOffBat === 0) return `Dot ball. ${bowler} keeps ${striker} quiet.`;
  return `${bowler} to ${striker}, ${runsOffBat} run${runsOffBat === 1 ? "" : "s"}.`;
}

function buildInningsDeliveries(
  innings: number,
  battingLineup: readonly string[],
  overs: readonly OverSpec[],
  startSeq: number,
): CanonicalDelivery[] {
  const deliveries: CanonicalDelivery[] = [];
  let strikerIndex = 0;
  let nonStrikerIndex = 1;
  let nextBatterIndex = 2;
  let seq = startSeq;

  for (let overIndex = 0; overIndex < overs.length; overIndex += 1) {
    const over = overs[overIndex]!;
    const overNumber = overIndex + 1;
    let legalBallInOver = 0;
    let ballInOver = 0;

    for (const token of over.balls) {
      ballInOver += 1;
      const parsed = parseToken(token);
      const striker = battingLineup[strikerIndex] ?? "Unknown batter";
      const nonStriker = battingLineup[nonStrikerIndex] ?? "Unknown batter";
      const totalRuns = parsed.runsOffBat + parsed.extras.total;
      const isLegal = parsed.isLegal;
      const wicket: WicketDetail | null = parsed.dismissal
        ? {
            kind: parseWicketKind(parsed.dismissal),
            dismissedPlayer: striker,
            bowler: over.bowler,
            fielder: parsed.dismissal.startsWith("c ")
              ? parsed.dismissal.slice(2, parsed.dismissal.indexOf(" b ")).trim()
              : null,
            dismissal: parsed.dismissal,
            review: parsed.dismissal.includes("lbw b Jamieson"),
          }
        : null;

      const commentaryKey = `${innings}:${overNumber}:${legalBallInOver + (isLegal ? 1 : 0)}`;
      const commentary = buildCommentary(
        innings,
        overNumber,
        legalBallInOver,
        over.bowler,
        striker,
        parsed.runsOffBat,
        parsed.extras,
        wicket,
        commentaryKey,
      );

      const seedKey = `${IPL_2025_FINAL_MATCH_ID}:${innings}:${overNumber}:${ballInOver}:${seq}`;
      const telemetry = deterministicTelemetry(seedKey, parsed.runsOffBat, HANDEDNESS[striker]);
      if (innings === 2 && overNumber === 20 && parsed.runsOffBat >= 4) {
        telemetry.ballTrackingSource = "recorded";
      }

      seq += 1;
      deliveries.push({
        id: `${IPL_2025_FINAL_MATCH_ID}-d${seq}`,
        seq,
        matchId: IPL_2025_FINAL_MATCH_ID,
        innings,
        overNumber,
        ballInOver,
        deliveryIndex: seq,
        striker,
        nonStriker,
        bowler: over.bowler,
        runsOffBat: parsed.runsOffBat,
        extras: parsed.extras,
        totalRuns,
        isLegal,
        extraKind: parsed.extraKind,
        wicket,
        commentary,
        timestamp: new Date(
          Date.parse(IPL_2025_FINAL_METADATA.date) + (seq - 1) * 30_000,
        ).toISOString(),
        telemetry,
      });

      if (isLegal) {
        legalBallInOver += 1;
      }

      const rotationRuns =
        parsed.runsOffBat + parsed.extras.byes + parsed.extras.legByes;
      if ((isLegal || parsed.extraKind === "no_ball") && rotationRuns % 2 === 1) {
        const swap = strikerIndex;
        strikerIndex = nonStrikerIndex;
        nonStrikerIndex = swap;
      }

      if (wicket) {
        strikerIndex = nextBatterIndex;
        nextBatterIndex += 1;
      }

      if (isLegal && legalBallInOver === 6) {
        const swap = strikerIndex;
        strikerIndex = nonStrikerIndex;
        nonStrikerIndex = swap;
      }
    }
  }

  return deliveries;
}

let cachedDeliveries: CanonicalDelivery[] | null = null;

export function getIpl2025FinalDeliveries(): CanonicalDelivery[] {
  if (cachedDeliveries) return cachedDeliveries.slice();
  const first = buildInningsDeliveries(1, IPL_2025_FINAL_METADATA.battingLineups.rcb!, FIRST_INNINGS_OVERS, 1);
  const second = buildInningsDeliveries(2, IPL_2025_FINAL_METADATA.battingLineups.pbks!, SECOND_INNINGS_OVERS, first.length + 1);
  cachedDeliveries = [...first, ...second];
  return cachedDeliveries.slice();
}

export function createIpl2025FinalSnapshot(throughDelivery?: number): MatchSnapshot {
  const deliveries = getIpl2025FinalDeliveries();
  return replayDeliveries(
    IPL_2025_FINAL_METADATA,
    deliveries,
    throughDelivery === undefined ? deliveries.length : throughDelivery,
  );
}

export const IPL_2025_FINAL_DELIVERY_COUNT =
  FIRST_INNINGS_OVERS.reduce((sum, over) => sum + over.balls.length, 0) +
  SECOND_INNINGS_OVERS.reduce((sum, over) => sum + over.balls.length, 0);
