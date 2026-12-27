import { formatOvers } from "../engines/format";
import type { CanonicalDelivery, InningsSnapshot, MatchSnapshot } from "../types/cricket";

interface ScorecardViewProps {
  snapshot: MatchSnapshot;
}

function teamName(snapshot: MatchSnapshot, teamId: string): string {
  const team = snapshot.metadata.teams.find((team) => team.id === teamId);
  return team?.shortName || team?.name || "";
}

function safeFixed(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "0.00";
}

function getMatchups(deliveries: readonly CanonicalDelivery[], innings: number) {
  const map = new Map<string, { batter: string; bowler: string; runs: number; balls: number; wickets: number }>();
  for (const delivery of deliveries.filter(
    (ball) => ball.innings === innings && ball.striker && ball.bowler,
  )) {
    const key = `${delivery.striker}:${delivery.bowler}`;
    const matchup = map.get(key) ?? {
      batter: delivery.striker,
      bowler: delivery.bowler,
      runs: 0,
      balls: 0,
      wickets: 0,
    };
    matchup.runs += delivery.runsOffBat;
    if (delivery.isLegal) matchup.balls += 1;
    if (delivery.wicket?.dismissedPlayer === delivery.striker) matchup.wickets += 1;
    map.set(key, matchup);
  }
  return [...map.values()].sort((a, b) => b.balls - a.balls).slice(0, 5);
}

function InningsCard({ innings, snapshot }: { innings: InningsSnapshot; snapshot: MatchSnapshot }) {
  const extras = innings.extras;
  const extrasParts = [
    extras.wides > 0 ? `wd ${extras.wides}` : null,
    extras.noBalls > 0 ? `nb ${extras.noBalls}` : null,
    extras.byes > 0 ? `b ${extras.byes}` : null,
    extras.legByes > 0 ? `lb ${extras.legByes}` : null,
    extras.penalties > 0 ? `pen ${extras.penalties}` : null,
  ].filter(Boolean);

  return (
    <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {teamName(snapshot, innings.battingTeamId) && `${teamName(snapshot, innings.battingTeamId)} · `}
            Innings {innings.innings}
          </h3>
          <p className="text-[11px] text-slate-500">
            Extras {extras.total} {extrasParts.length > 0 ? `(${extrasParts.join(", ")})` : ""}
          </p>
        </div>
        <p className="text-lg font-extrabold tabular-nums text-slate-900">
          {innings.runs}/{innings.wickets}
          <span className="ml-1 text-xs font-medium text-slate-500">
            ({formatOvers(innings.legalBalls)} ov)
          </span>
        </p>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-medium text-slate-600 tabular-nums">
        <span>CRR {safeFixed(innings.metrics.crr)}</span>
        {innings.metrics.target !== null && <span>Target {innings.metrics.target}</span>}
        {innings.metrics.rrr !== null && <span>RRR {safeFixed(innings.metrics.rrr)}</span>}
        {innings.metrics.runsRequired !== null && (
          <span>Need {innings.metrics.runsRequired} run{innings.metrics.runsRequired === 1 ? "" : "s"}</span>
        )}
        {innings.metrics.legalBallsRemaining > 0 && (
          <span>{innings.metrics.legalBallsRemaining} ball{innings.metrics.legalBallsRemaining === 1 ? "" : "s"} left</span>
        )}
        {innings.striker && <span>Striker {innings.striker}</span>}
      </div>

      <h4 className="mt-4 text-[11px] font-bold tracking-wide text-slate-500 uppercase">Batting</h4>
      <div className="mt-1.5 overflow-x-auto">
        <table className="w-full min-w-[360px] text-left text-xs tabular-nums">
          <thead className="text-[10px] tracking-wide text-slate-400 uppercase">
            <tr>
              <th className="py-1.5 font-semibold">Batter</th>
              <th className="py-1.5 text-right font-semibold">R</th>
              <th className="py-1.5 text-right font-semibold">B</th>
              <th className="py-1.5 text-right font-semibold">4s</th>
              <th className="py-1.5 text-right font-semibold">6s</th>
              <th className="py-1.5 text-right font-semibold">SR</th>
              <th className="py-1.5 pl-3 font-semibold">Dismissal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {innings.batting.map((batter) => (
              <tr key={batter.name}>
                <td className="py-1.5 font-semibold text-slate-900">{batter.name}</td>
                <td className="py-1.5 text-right font-bold">{batter.runs}</td>
                <td className="py-1.5 text-right text-slate-600">{batter.balls}</td>
                <td className="py-1.5 text-right text-slate-600">{batter.fours}</td>
                <td className="py-1.5 text-right text-slate-600">{batter.sixes}</td>
                <td className="py-1.5 text-right text-slate-600">{batter.strikeRate.toFixed(1)}</td>
                <td className="py-1.5 pl-3 text-[11px] text-slate-500">
                  {batter.isNotOut ? "not out" : batter.dismissal}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4 className="mt-4 text-[11px] font-bold tracking-wide text-slate-500 uppercase">Bowling</h4>
      <div className="mt-1.5 overflow-x-auto">
        <table className="w-full min-w-[360px] text-left text-xs tabular-nums">
          <thead className="text-[10px] tracking-wide text-slate-400 uppercase">
            <tr>
              <th className="py-1.5 font-semibold">Bowler</th>
              <th className="py-1.5 text-right font-semibold">O</th>
              <th className="py-1.5 text-right font-semibold">M</th>
              <th className="py-1.5 text-right font-semibold">R</th>
              <th className="py-1.5 text-right font-semibold">W</th>
              <th className="py-1.5 text-right font-semibold">Econ</th>
              <th className="py-1.5 text-right font-semibold">0s</th>
              <th className="py-1.5 text-right font-semibold">4s</th>
              <th className="py-1.5 text-right font-semibold">6s</th>
              <th className="py-1.5 text-right font-semibold">WD</th>
              <th className="py-1.5 text-right font-semibold">NB</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {innings.bowling.map((bowler) => (
              <tr key={bowler.name}>
                <td className="py-1.5 font-semibold text-slate-900">{bowler.name}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.overs}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.maidens}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.runs}</td>
                <td className="py-1.5 text-right font-bold">{bowler.wickets}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.economy.toFixed(2)}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.dotBalls}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.fours}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.sixes}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.wides}</td>
                <td className="py-1.5 text-right text-slate-600">{bowler.noBalls}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {innings.fallOfWickets.length > 0 && (
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          <span className="font-semibold text-slate-600">Fall of wickets: </span>
          {innings.fallOfWickets
            .map((fow) => `${fow.runs}-${fow.wicketNumber} (${fow.batter}, ${fow.overs})`)
            .join(" · ")}
        </p>
      )}

      {innings.partnerships.some((partnership) => partnership.batterOne && partnership.batterTwo) && (
        <div className="mt-4">
          <h4 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">Partnerships</h4>
          <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {innings.partnerships.filter((partnership) => partnership.batterOne && partnership.batterTwo).slice(-6).map((partnership, index) => (
              <div key={`${partnership.batterOne}-${partnership.batterTwo}-${index}`} className="rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
                <p className="font-semibold text-slate-800">
                  {partnership.batterOne} + {partnership.batterTwo}
                </p>
                <p className="mt-0.5 text-slate-500 tabular-nums">
                  {partnership.runs} runs · {partnership.balls} balls
                  {partnership.wicketNumber ? ` · ended at wicket ${partnership.wicketNumber}` : " · current"}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4">
        <h4 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">Head-to-head matchups</h4>
        {getMatchups(snapshot.deliveries, innings.innings).length === 0 ? (
          <p className="mt-1.5 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            No batter and bowler matchups are recorded.
          </p>
        ) : (
        <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {getMatchups(snapshot.deliveries, innings.innings).map((matchup) => (
            <div key={`${matchup.batter}-${matchup.bowler}`} className="rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
              <p className="font-semibold text-slate-800">{matchup.batter} vs {matchup.bowler}</p>
              <p className="mt-0.5 text-slate-500 tabular-nums">
                {matchup.runs} runs · {matchup.balls} balls · {matchup.wickets} wicket{matchup.wickets === 1 ? "" : "s"}
              </p>
            </div>
          ))}
        </div>
        )}
      </div>
    </section>
  );
}

export function ScorecardView({ snapshot }: ScorecardViewProps) {
  if (snapshot.deliveries.length === 0) {
    return (
      <p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
        No deliveries have been recorded for this match yet.
      </p>
    );
  }
  return (
    <div className="space-y-3.5">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        {(snapshot.metadata.competition || snapshot.metadata.title) && (
          <p className="text-[11px] font-semibold tracking-wide text-emerald-800 uppercase">
            {[snapshot.metadata.competition, snapshot.metadata.title].filter(Boolean).join(" · ")}
          </p>
        )}
        <h2 className="mt-1 text-lg font-extrabold text-slate-900">
          {snapshot.resultSummary || "Scorecard"}
        </h2>
        {[snapshot.metadata.date.slice(0, 10), snapshot.metadata.venue, snapshot.metadata.city].filter(Boolean).length > 0 && (
          <p className="mt-1 text-xs text-slate-500">
            {[snapshot.metadata.date.slice(0, 10), snapshot.metadata.venue, snapshot.metadata.city]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
          {snapshot.target !== null && <span>Target {snapshot.target}</span>}
          {snapshot.metadata.playerOfTheMatch && (
            <span>Player of the Match: {snapshot.metadata.playerOfTheMatch}</span>
          )}
          {snapshot.events.some((event) => event.kind === "impact_player") && (
            <span>Impact players recorded</span>
          )}
        </div>
      </section>

      {snapshot.innings.length === 0 ? (
        <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-500 ring-1 ring-slate-200/80">
          No deliveries yet for this match.
        </p>
      ) : (
        snapshot.innings.map((innings) => (
          <InningsCard key={innings.innings} innings={innings} snapshot={snapshot} />
        ))
      )}

      {snapshot.events.length > 0 && (
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
          <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">Match events</h3>
          <div className="mt-2 space-y-1.5">
            {snapshot.events.slice(-12).map((event) => (
              <div key={event.id} className="flex gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px]">
                <span className="w-12 shrink-0 font-bold text-pitch-700 tabular-nums">{event.overLabel}</span>
                <span className="text-slate-600">{event.description}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {Object.entries(snapshot.metadata.squads).length > 0 && (
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
          <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">Squads & impact players</h3>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {Object.entries(snapshot.metadata.squads).map(([teamId, squad]) => (
              <div key={teamId} className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs font-bold text-slate-900">{teamName(snapshot, teamId)}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  {squad.map((player) => player.name).join(" · ")}
                </p>
              </div>
            ))}
          </div>
          {snapshot.metadata.impactPlayers.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {snapshot.metadata.impactPlayers.map((entry) => (
                <span key={`${entry.teamId}-${entry.playerIn}`} className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">
                  Impact: {entry.playerIn} in · {entry.playerOut} out
                </span>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
