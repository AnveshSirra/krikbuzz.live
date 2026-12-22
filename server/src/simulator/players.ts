export const TIGERS_PLAYERS = [
  "Arjun Rao",
  "Kabir Sen",
  "Vihaan Das",
  "Rohan Mehta",
  "Ishaan Kapoor",
  "Dev Arora",
  "Nikhil Bhat",
  "Kunal Sethi",
  "Sameer Iyer",
  "Aditya Bose",
  "Yash Malhotra",
] as const;

export const FALCONS_PLAYERS = [
  "Dev Malhotra",
  "Ayaan Khanna",
  "Neil Varma",
  "Raghav Menon",
  "Siddharth Rao",
  "Pranav Joshi",
  "Manav Gill",
  "Rehan Dsouza",
  "Harsh Venkatesh",
  "Om Prakash",
  "Aarav Nair",
] as const;

export interface DeliveryPlayerHistory {
  over_number: number;
  ball_in_over: number;
  runs_off_bat: number;
  is_legal: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  striker: string | null;
  non_striker: string | null;
  bowler: string | null;
}

export interface DeliveryPlayerAssignment {
  striker: string;
  nonStriker: string;
  bowler: string;
  overNumber: number;
  ballInOver: number;
}

export function getTeamsForInnings(innings: number): {
  batting: readonly string[];
  bowling: readonly string[];
} {
  return innings % 2 === 1
    ? { batting: TIGERS_PLAYERS, bowling: FALCONS_PLAYERS }
    : { batting: FALCONS_PLAYERS, bowling: TIGERS_PLAYERS };
}

function chooseBowler(
  bowlers: readonly string[],
  overNumber: number,
  previousOverBowler: string | undefined,
): string {
  const index = (overNumber - 1) % bowlers.length;
  const candidate = bowlers[index];

  if (candidate === undefined) {
    throw new Error("A bowling lineup must contain at least one player.");
  }

  if (candidate !== previousOverBowler) {
    return candidate;
  }

  const nextCandidate = bowlers[(index + 1) % bowlers.length];
  if (nextCandidate === undefined) {
    throw new Error("A bowling lineup must contain at least two players.");
  }

  return nextCandidate;
}

export function getNextDeliveryPlayers(
  history: readonly DeliveryPlayerHistory[],
  innings: number,
): DeliveryPlayerAssignment {
  const { batting, bowling } = getTeamsForInnings(innings);
  const firstBatter = batting[0];
  const secondBatter = batting[1];

  if (firstBatter === undefined || secondBatter === undefined) {
    throw new Error("A batting lineup must contain at least two players.");
  }

  let striker = firstBatter;
  let nonStriker = secondBatter;
  const usedBatters = new Set<string>();
  const legalBallsByOver = new Map<number, number>();

  for (const ball of history) {
    striker = ball.striker ?? striker;
    nonStriker = ball.non_striker ?? nonStriker;
    usedBatters.add(striker);
    usedBatters.add(nonStriker);

    if (ball.wicket_type !== null) {
      const dismissedPlayer = ball.dismissed_player ?? striker;
      usedBatters.add(dismissedPlayer);
      const nextBatter = batting.find((player) => !usedBatters.has(player));

      if (nextBatter !== undefined) {
        if (dismissedPlayer === nonStriker) {
          nonStriker = nextBatter;
        } else {
          striker = nextBatter;
        }
        usedBatters.add(nextBatter);
      }
    }

    if (ball.runs_off_bat % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (ball.is_legal) {
      const legalBalls = (legalBallsByOver.get(ball.over_number) ?? 0) + 1;
      legalBallsByOver.set(ball.over_number, legalBalls);

      if (legalBalls === 6) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const lastBall = history[history.length - 1];
  let overNumber = 1;
  let ballInOver = 1;

  if (lastBall) {
    const legalBallsInLastOver = legalBallsByOver.get(lastBall.over_number) ?? 0;
    if (legalBallsInLastOver >= 6) {
      overNumber = lastBall.over_number + 1;
    } else {
      overNumber = lastBall.over_number;
      ballInOver = lastBall.ball_in_over + 1;
    }
  }

  const sameOverBowler = [...history]
    .reverse()
    .find((ball) => ball.over_number === overNumber && ball.bowler !== null)?.bowler;
  const previousOverBowler = [...history]
    .reverse()
    .find((ball) => ball.over_number < overNumber && ball.bowler !== null)?.bowler
    ?? undefined;
  const bowler = sameOverBowler ?? chooseBowler(bowling, overNumber, previousOverBowler);

  return { striker, nonStriker, bowler, overNumber, ballInOver };
}
