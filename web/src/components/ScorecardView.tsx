import { formatOvers } from "../engines/format";
import type { InningsSnapshot, MatchSnapshot } from "../types/cricket";

interface ScorecardViewProps {
  snapshot: MatchSnapshot;
}

function teamName(snapshot: MatchSnapshot, teamId: string): string {
  return snapshot.metadata.teams.find((team) => team.id === teamId)?.shortName ?? teamId;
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
            {teamName(snapshot, innings.battingTeamId)} · Innings {innings.innings}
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
        <span>CRR {innings.metrics.crr.toFixed(2)}</span>
        {innings.metrics.target !== null && <span>Target {innings.metrics.target}</span>}
        {innings.metrics.rrr !== null && <span>RRR {innings.metrics.rrr.toFixed(2)}</span>}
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
    </section>
  );
}

export function ScorecardView({ snapshot }: ScorecardViewProps) {
  return (
    <div className="space-y-3.5">
      <section className="rounded-2xl bg-pitch-900 p-4 text-white shadow-xs">
        <p className="text-[11px] font-semibold tracking-wide text-emerald-300 uppercase">
          {snapshot.metadata.competition} · {snapshot.metadata.title}
        </p>
        <h2 className="mt-1 text-lg font-extrabold">
          {snapshot.resultSummary || "Scorecard"}
        </h2>
        <p className="mt-1 text-xs text-emerald-100/80">
          {[snapshot.metadata.date.slice(0, 10), snapshot.metadata.venue, snapshot.metadata.city]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-emerald-100/90">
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
    </div>
  );
}
