export interface Delivery {
  runs_bat: number;
  runs_extras: number;
  is_legal: boolean;
  is_wicket: boolean;
}

export interface Scorecard {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export function scorecardFromTotals(runs: number, wickets: number, legalBalls: number): Scorecard {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;

  return {
    runs,
    wickets,
    legalBalls,
    overs: `${completedOvers}.${ballsInOver}`,
    runRate: legalBalls === 0 ? 0 : runs / (legalBalls / 6),
  };
}

export function computeScorecard(deliveries: readonly Delivery[]): Scorecard {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const delivery of deliveries) {
    runs += delivery.runs_bat + delivery.runs_extras;

    if (delivery.is_wicket) {
      wickets += 1;
    }

    if (delivery.is_legal) {
      legalBalls += 1;
    }
  }

  return scorecardFromTotals(runs, wickets, legalBalls);
}
