import { useMemo, useState } from "react";
import { buildAnalyticsSnapshot } from "../engines/analytics";
import type { MatchSnapshot } from "../types/cricket";

interface AnalyticsViewProps {
  snapshot: MatchSnapshot;
}

function safeFixed(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "0.00";
}

export function AnalyticsView({ snapshot }: AnalyticsViewProps) {
  const [selectedInnings, setSelectedInnings] = useState<number | "all">("all");
  const availableInnings = useMemo(
    () => [...new Set(snapshot.deliveries.map((delivery) => delivery.innings))].sort(),
    [snapshot.deliveries],
  );

  const inningsNumber =
    selectedInnings === "all" ? snapshot.activeInnings : selectedInnings;
  const visibleDeliveries = useMemo(
    () =>
      selectedInnings === "all"
        ? snapshot.deliveries
        : snapshot.deliveries.filter((delivery) => delivery.innings === selectedInnings),
    [snapshot.deliveries, selectedInnings],
  );
  const scoped = useMemo(
    () =>
      selectedInnings === "all"
        ? {
            ...snapshot,
            deliveries: visibleDeliveries,
          }
        : snapshot,
    [snapshot, selectedInnings, visibleDeliveries],
  );
  const scopedAnalytics = useMemo(
    () => buildAnalyticsSnapshot(scoped, inningsNumber),
    [scoped, inningsNumber],
  );
  const maxOverRuns = Math.max(1, ...scopedAnalytics.overByOver.map((over) => over.runs));
  const maxSectorRuns = Math.max(
    1,
    ...scopedAnalytics.spatial.sectors.map((sector) => sector.runs),
  );

  return (
    <div className="space-y-3.5">
      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Analytics</h2>
            <p className="text-[11px] text-slate-500">
              ESPNcricinfo-style scoring phases, over momentum, and shot telemetry
            </p>
          </div>
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSelectedInnings("all")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                selectedInnings === "all" ? "bg-pitch-800 text-white" : "text-slate-600"
              }`}
            >
              Match
            </button>
            {availableInnings.map((innings) => (
              <button
                type="button"
                key={innings}
                onClick={() => setSelectedInnings(innings)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  selectedInnings === innings ? "bg-pitch-800 text-white" : "text-slate-600"
                }`}
              >
                Inn {innings}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Total runs", value: scopedAnalytics.breakdown.totalRuns },
            { label: "Boundaries", value: scopedAnalytics.breakdown.boundaries },
            { label: "Dot %", value: `${scopedAnalytics.breakdown.dotPercent.toFixed(1)}%` },
            { label: "Extras %", value: `${scopedAnalytics.breakdown.extrasPercent.toFixed(1)}%` },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl bg-slate-50 p-2.5">
              <p className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                {stat.label}
              </p>
              <p className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
        <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
          Scoring breakdown
        </h3>
        {scopedAnalytics.breakdown.totalDeliveries === 0 ? (
          <p className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
            No scoring data is available at this replay position.
          </p>
        ) : (
        <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          {(() => {
            const colors = ["#94a3b8", "#1a4b3d", "#4d7c0f", "#0891b2", "#0ea5e9", "#10b981", "#f59e0b"];
            let offset = 0;
            const stops = scopedAnalytics.breakdown.slices.map((slice, index) => {
              const start = offset;
              offset += slice.percentage;
              return `${colors[index % colors.length]} ${start}% ${offset}%`;
            });
            return (
              <div
                role="img"
                aria-label="Scoring breakdown donut chart"
                className="relative h-36 w-36 rounded-full"
                style={{ background: `conic-gradient(${stops.join(", ")})` }}
              >
                <div className="absolute inset-8 rounded-full bg-white text-center">
                  <div className="flex h-full flex-col items-center justify-center">
                    <strong className="text-xl tabular-nums">{scopedAnalytics.breakdown.totalRuns}</strong>
                    <span className="text-[10px] uppercase text-slate-400">runs</span>
                  </div>
                </div>
              </div>
            );
          })()}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
            {scopedAnalytics.breakdown.slices.map((slice, index) => (
              <span key={slice.key} className="tabular-nums">
                <i
                  className="mr-1.5 inline-block h-2 w-2 rounded-full"
                  style={{ background: ["#94a3b8", "#1a4b3d", "#4d7c0f", "#0891b2", "#0ea5e9", "#10b981", "#f59e0b"][index] }}
                />
                {slice.label}: <strong>{slice.count}</strong> ({slice.percentage.toFixed(0)}%)
              </span>
            ))}
          </div>
        </div>
        )}
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
        <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
          Over by over · Manhattan
        </h3>
        <div className="mt-3 flex h-32 items-end gap-1 overflow-x-auto pb-1">
          {scopedAnalytics.breakdown.totalDeliveries === 0 && (
            <p className="m-auto text-xs text-slate-500">No over data is available.</p>
          )}
          {scopedAnalytics.overByOver.map((over) => (
            <div key={over.over} className="relative flex min-w-[18px] flex-1 flex-col items-center gap-1">
              <div
                title={`Over ${over.over}: ${over.runs} runs, ${over.wickets} wickets`}
                style={{ height: `${Math.max(4, (over.runs / maxOverRuns) * 88)}%` }}
                className={`w-full rounded-t ${
                  over.wickets > 0 ? "bg-rose-500" : over.runs >= 15 ? "bg-emerald-500" : "bg-pitch-700"
                }`}
              />
              {over.wickets > 0 && (
                <span className="absolute top-0 text-[9px] font-bold text-rose-700">W×{over.wickets}</span>
              )}
              <span className="text-[9px] text-slate-400 tabular-nums">{over.over}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
        <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
          Phase comparison
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[340px] text-left text-xs tabular-nums">
            <thead className="text-[10px] tracking-wide text-slate-400 uppercase">
              <tr>
                <th className="py-1.5 font-semibold">Phase</th>
                <th className="py-1.5 text-right font-semibold">Runs</th>
                <th className="py-1.5 text-right font-semibold">Wkts</th>
                <th className="py-1.5 text-right font-semibold">RR</th>
                <th className="py-1.5 text-right font-semibold">Dot%</th>
                <th className="py-1.5 text-right font-semibold">Bnd%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedAnalytics.phases.map((phase) => (
                <tr key={phase.phase}>
                  <td className="py-1.5 font-semibold text-slate-900">{phase.label}</td>
                  <td className="py-1.5 text-right">{phase.runs}</td>
                  <td className="py-1.5 text-right">{phase.wickets}</td>
                  <td className="py-1.5 text-right">{safeFixed(phase.runRate)}</td>
                  <td className="py-1.5 text-right text-slate-600">{phase.dotPercent.toFixed(0)}</td>
                  <td className="py-1.5 text-right text-slate-600">
                    {phase.boundaryPercent.toFixed(0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
          <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
            Top batters
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs tabular-nums">
            {scopedAnalytics.topBatters.slice(0, 5).map((batter) => (
              <li key={`${batter.innings}-${batter.name}`} className="flex justify-between gap-2">
                <span className="truncate font-semibold text-slate-900">{batter.name}</span>
                <span className="shrink-0 text-slate-600">
                  {batter.runs} ({batter.balls}) · SR {batter.strikeRate.toFixed(0)}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
          <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
            Top bowlers
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs tabular-nums">
            {scopedAnalytics.topBowlers.slice(0, 5).map((bowler) => (
              <li key={`${bowler.innings}-${bowler.name}`} className="flex justify-between gap-2">
                <span className="truncate font-semibold text-slate-900">{bowler.name}</span>
                <span className="shrink-0 text-slate-600">
                  {bowler.wickets}/{bowler.runs} ({bowler.overs}) · {bowler.economy.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
        <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
          Spatial & control telemetry
        </h3>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
          <span>Control {scopedAnalytics.spatial.averageControlPercent.toFixed(1)}%</span>
          <span>Power {scopedAnalytics.spatial.averagePowerPercent.toFixed(1)}%</span>
          <span>Recorded {scopedAnalytics.spatial.recorded}</span>
          <span>Deterministic fallback {scopedAnalytics.spatial.fallbacks}</span>
        </div>
        {scopedAnalytics.spatial.totalDeliveries === 0 ? (
          <p className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
            No delivery telemetry is available yet.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <h4 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Wagon wheel</h4>
              <svg viewBox="0 0 200 200" role="img" aria-label="Wagon wheel scoring sectors" className="mx-auto mt-2 h-48 w-48 rounded-full bg-emerald-950">
                <circle cx="100" cy="100" r="72" fill="#166534" stroke="#a7f3d0" strokeWidth="1" />
                <circle cx="100" cy="100" r="24" fill="#dcfce7" opacity="0.9" />
                {scopedAnalytics.spatial.sectors.map((sector) => {
                  const angle = ((sector.sector - 1) * 45 - 90) * (Math.PI / 180);
                  const length = 28 + (sector.runs / Math.max(1, maxSectorRuns)) * 58;
                  const x = 100 + Math.cos(angle) * length;
                  const y = 100 + Math.sin(angle) * length;
                  return (
                    <g key={sector.sector}>
                      <line x1="100" y1="100" x2={x} y2={y} stroke={sector.runs > 0 ? "#facc15" : "#94a3b8"} strokeWidth={Math.max(2, sector.balls * 0.35)} opacity="0.9" />
                      <circle cx={x} cy={y} r={3 + Math.min(6, sector.runs / 10)} fill="#fff" />
                    </g>
                  );
                })}
              </svg>
              <div className="mt-1 grid grid-cols-2 gap-1 text-[9px] text-slate-500">
                {scopedAnalytics.spatial.sectors.map((sector) => (
                  <span key={sector.sector}>{sector.sector}. {sector.label}: {sector.runs}</span>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Pitch map</h4>
              <div className="relative mx-auto mt-2 h-48 w-32 overflow-hidden rounded-[48%] bg-amber-100 ring-1 ring-amber-300">
                {scopedAnalytics.spatial.normalizedCoordinates.map((point, index) => (
                  <span
                    key={index}
                    title={`Delivery ${index + 1}: ${point.x.toFixed(0)}, ${point.y.toFixed(0)}`}
                    className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-700/80"
                    style={{ left: `${point.x}%`, top: `${point.y}%` }}
                  />
                ))}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1 text-[10px] text-slate-600">
                {Object.entries(scopedAnalytics.spatial.pitchLengths).map(([pitch, count]) => (
                  <span key={pitch} className="rounded bg-slate-50 px-2 py-1 text-center tabular-nums">
                    {pitch}: {count}
                  </span>
                ))}
              </div>
              <div className="mt-1 flex justify-center gap-2 text-[10px] text-slate-500">
                {Object.entries(scopedAnalytics.spatial.handedness).map(([hand, count]) => (
                  <span key={hand}>{hand}: {count}</span>
                ))}
              </div>
            </div>
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {scopedAnalytics.spatial.sectors.map((sector) => (
            <div key={sector.sector} className="rounded-lg bg-slate-50 p-2">
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>{sector.label}</span>
                <span className="tabular-nums">{sector.runs} runs</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-pitch-700"
                  style={{ width: `${Math.max(3, (sector.runs / maxSectorRuns) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
