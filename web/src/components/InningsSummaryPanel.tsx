import { useCallback, useEffect, useRef, useState } from "react";
import {
  getInningsSummary,
  getUserFacingError,
  type InningsSummaryResponse,
} from "../lib/api";
import type { BallDelivery } from "../types/match";

interface InningsSummaryPanelProps {
  apiBaseUrl: string;
  matchId: string;
  latestBall: BallDelivery | null;
  inningsComplete: boolean;
}

export function InningsSummaryPanel({
  apiBaseUrl,
  matchId,
  latestBall,
  inningsComplete,
}: InningsSummaryPanelProps) {
  const [selectedInnings, setSelectedInnings] = useState<number | undefined>(undefined);
  const [result, setResult] = useState<InningsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [previousOver, setPreviousOver] = useState<string | null>(null);
  const previousInningsComplete = useRef(false);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    if (result) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    void getInningsSummary(apiBaseUrl, matchId, {
      innings: selectedInnings,
      signal: controller.signal,
    }).then((summary) => {
      setResult(summary);
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) {
        setError(getUserFacingError(requestError));
      }
    }).finally(() => {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    });

    return () => controller.abort();
  }, [apiBaseUrl, matchId, selectedInnings, refreshKey]);

  useEffect(() => {
    if (!latestBall) return;
    const currentOver = `${latestBall.innings}:${latestBall.over_number}`;
    if (previousOver !== null && previousOver !== currentOver) {
      refresh();
    }
    setPreviousOver(currentOver);
  }, [latestBall?.innings, latestBall?.over_number, refresh, previousOver]);

  useEffect(() => {
    if (inningsComplete && !previousInningsComplete.current) {
      refresh();
    }
    previousInningsComplete.current = inningsComplete;
  }, [inningsComplete, refresh]);

  const inningsOptions = result?.inningsOptions ?? [];
  const aggregates = result?.aggregates ?? null;
  const shownWickets = aggregates?.wicketsList.slice(-5) ?? [];
  const shownHighlights = aggregates?.keyDeliveries.slice(-3) ?? [];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">Match recap</p>
          <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            Innings summary
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Grounded in recorded deliveries and refreshed at over or innings boundaries.
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing || loading}
          className="min-h-11 rounded-xl border border-slate-300 px-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-700"
        >
          {refreshing ? "Updating..." : "Refresh"}
        </button>
      </div>

      {inningsOptions.length > 1 && (
        <div
          className="mb-4 flex flex-wrap gap-2"
          role="group"
          aria-label="Select innings"
        >
          {inningsOptions.map((innings) => {
            const active = result?.innings === innings;
            return (
              <button
                type="button"
                key={innings}
                aria-pressed={active}
                onClick={() => setSelectedInnings(innings)}
                className={`min-h-11 rounded-xl px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                  active
                    ? "bg-pitch-800 text-white"
                    : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                Innings {innings}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}

      {loading && !result ? (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          Loading innings summary...
        </p>
      ) : error && !result ? (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          The innings summary could not be loaded. Use Refresh to try again.
        </p>
      ) : result ? (
        <div className="space-y-4">
          {!result.hasDeliveries && (
            <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              No deliveries have been recorded for innings {result.innings} yet.
            </p>
          )}

          <div
            role="region"
            aria-label="Innings summary"
            aria-live="polite"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-950"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h2 className="font-bold">Innings {result.innings}</h2>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                {result.source === "gemini" ? "AI recap" : "Scorecard fallback"}
              </span>
            </div>
            <p>{result.summary}</p>
            {result.source === "fallback" && (
              <p className="mt-2 text-xs text-emerald-800/75">
                The AI recap is temporarily unavailable; this summary is grounded in the live scorecard.
              </p>
            )}
          </div>

          {aggregates && (
            <>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Score", value: `${result.scorecard.runs}/${result.scorecard.wickets}` },
                  { label: "Overs", value: result.scorecard.overs },
                  { label: "Run rate", value: result.scorecard.runRate.toFixed(2) },
                  { label: "Deliveries", value: String(aggregates.deliveryCount) },
                  { label: "Fours", value: String(aggregates.fours) },
                  { label: "Sixes", value: String(aggregates.sixes) },
                  { label: "Dot balls", value: String(aggregates.dotBalls) },
                  { label: "Extras", value: String(aggregates.extras) },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                      {item.label}
                    </dt>
                    <dd className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>

              {(aggregates.topScorer || aggregates.topBowler) && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {aggregates.topScorer && (
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                        Top scorer
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {aggregates.topScorer.player}
                      </p>
                      <p className="text-xs tabular-nums text-slate-600">
                        {aggregates.topScorer.runs} runs off {aggregates.topScorer.ballsFaced} balls
                      </p>
                    </div>
                  )}
                  {aggregates.topBowler && (
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                        Top bowler
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {aggregates.topBowler.player}
                      </p>
                      <p className="text-xs tabular-nums text-slate-600">
                        {aggregates.topBowler.wickets} wicket(s) for{" "}
                        {aggregates.topBowler.runsConceded} runs in {aggregates.topBowler.overs} overs
                      </p>
                    </div>
                  )}
                </div>
              )}

              {shownWickets.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">
                    Wicket highlights
                  </h3>
                  <ul className="space-y-1.5">
                    {shownWickets.map((wicket) => (
                      <li
                        key={`wicket-${wicket.seq}`}
                        className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900"
                      >
                        <span className="font-mono text-xs text-rose-700">{wicket.overBall}</span>{" "}
                        {wicket.dismissedPlayer && `${wicket.dismissedPlayer} · `}{wicket.wicketType}
                        {wicket.bowler ? ` (${wicket.bowler})` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {shownHighlights.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">
                    Key deliveries
                  </h3>
                  <ul className="space-y-1.5">
                    {shownHighlights.map((delivery) => (
                      <li
                        key={`highlight-${delivery.seq}`}
                        className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"
                      >
                        <span className="font-mono text-xs text-slate-500">
                          {delivery.overBall}
                        </span>{" "}
                        {delivery.striker && (
                          <span className="font-semibold text-slate-900">{delivery.striker} </span>
                        )}
                        {delivery.runsOffBat} off bat
                        {delivery.extras > 0 ? `, ${delivery.extras} extra(s)` : ""}
                        {!delivery.isLegal ? " (illegal)" : ""}
                        {delivery.wicketType ? `, ${delivery.wicketType}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
