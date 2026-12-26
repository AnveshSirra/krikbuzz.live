import type { MatchSnapshot } from "../types/cricket";

interface LiveMatchSummaryProps {
  snapshot: MatchSnapshot | null;
}

function phaseLabel(overNumber: number): string {
  if (overNumber <= 6) return "Powerplay";
  if (overNumber <= 15) return "Middle overs";
  return "Death overs";
}

export function LiveMatchSummary({ snapshot }: LiveMatchSummaryProps) {
  if (!snapshot) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-live="polite">
        <p className="text-sm text-slate-500">The live match summary will appear when the score snapshot is ready.</p>
      </section>
    );
  }

  const innings = snapshot.innings.find((item) => item.innings === snapshot.activeInnings);
  if (!innings) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-live="polite">
        <h2 className="font-bold text-slate-900">AI Match Summary</h2>
        <p className="mt-1 text-sm text-slate-600">Waiting for the first delivery of the innings.</p>
      </section>
    );
  }

  const recent = snapshot.deliveries
    .filter((delivery) => delivery.innings === innings.innings)
    .slice(-12);
  const recentRuns = recent.reduce((total, delivery) => total + delivery.totalRuns, 0);
  const recentWickets = recent.filter((delivery) => delivery.wicket !== null).length;
  const currentBatters = [innings.striker, innings.nonStriker]
    .filter((name): name is string => name !== null)
    .map((name) => innings.batting.find((batter) => batter.name === name))
    .filter((batter) => batter !== undefined);
  const recentEvents = snapshot.events.slice(-3).reverse();
  const latestWicket = [...recent].reverse().find((delivery) => delivery.wicket !== null);
  const chase = innings.metrics;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
        <div>
          <p className="text-[10px] font-bold tracking-[0.16em] text-emerald-800 uppercase">Match intelligence</p>
          <h2 className="mt-1 text-lg font-extrabold tracking-tight text-slate-950">AI Match Summary</h2>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-100">
          {phaseLabel(Math.max(1, Number(innings.overs.split(".")[0]) + 1))}
        </span>
      </div>

      <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
        <div className="rounded-xl bg-pitch-900 p-4 text-white sm:col-span-2">
          <p className="text-xs font-medium text-emerald-200/80">Innings {innings.innings} · {innings.overs} overs</p>
          <p className="mt-1 font-display text-4xl font-bold leading-none tabular-nums">
            {innings.runs}/{innings.wickets}
            <span className="ml-2 font-sans text-sm font-medium text-emerald-100/70">CRR {innings.metrics.crr.toFixed(2)}</span>
          </p>
          {chase.isChase && chase.runsRequired !== null && chase.rrr !== null && (
            <p className="mt-3 border-t border-white/10 pt-3 text-sm text-white/90">
              Need <strong className="tabular-nums">{chase.runsRequired}</strong> from{" "}
              <strong className="tabular-nums">{chase.legalBallsRemaining}</strong> balls · RRR{" "}
              <strong className="tabular-nums">{chase.rrr.toFixed(2)}</strong>
            </p>
          )}
        </div>

        <div className="rounded-xl bg-slate-50 p-3.5">
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">Recent momentum · last {recent.length} balls</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{recentRuns} runs <span className="text-sm font-medium text-slate-500">· {recentWickets} wicket{recentWickets === 1 ? "" : "s"}</span></p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3.5">
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">Current bowler</p>
          <p className="mt-1 truncate text-sm font-bold text-slate-900">{innings.currentBowler ?? "Not available"}</p>
          {innings.bowling.find((bowler) => bowler.name === innings.currentBowler) && (
            <p className="mt-0.5 text-xs tabular-nums text-slate-500">
              {innings.bowling.find((bowler) => bowler.name === innings.currentBowler)!.overs} ov ·{" "}
              {innings.bowling.find((bowler) => bowler.name === innings.currentBowler)!.wickets}/
              {innings.bowling.find((bowler) => bowler.name === innings.currentBowler)!.runs}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-100 p-3.5 sm:col-span-2">
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">At the crease</p>
          {currentBatters.length > 0 ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {currentBatters.map((batter) => (
                <p key={batter.name} className="flex items-center justify-between gap-2 text-sm text-slate-700">
                  <span className="truncate font-semibold">{batter.name}</span>
                  <span className="shrink-0 font-mono text-xs tabular-nums">{batter.runs} ({batter.balls})</span>
                </p>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-slate-500">Batter figures will appear with the next update.</p>
          )}
        </div>

        <div className="sm:col-span-2">
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">Turning points</p>
          {recentEvents.length > 0 ? (
            <ul className="mt-2 space-y-1.5">
              {recentEvents.map((event) => (
                <li key={event.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                  <span className="mr-2 font-mono font-semibold text-emerald-800">{event.overLabel}</span>{event.description}
                </li>
              ))}
            </ul>
          ) : latestWicket ? (
            <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
              Wicket at {latestWicket.overNumber}.{latestWicket.ballInOver}: {latestWicket.wicket?.dismissedPlayer ?? "a batter"} dismissed.
            </p>
          ) : (
            <p className="mt-1 text-sm text-slate-500">Key moments will be highlighted as the match develops.</p>
          )}
        </div>
      </div>
      <p className="px-4 pb-4 text-[11px] leading-relaxed text-slate-400 sm:px-5">
        Snapshot-based match intelligence. The score, phase, momentum and chase equation refresh with the live feed.
      </p>
    </section>
  );
}
