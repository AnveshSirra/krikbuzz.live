import { useCallback, useEffect, useState } from "react";
import { getUserFacingError, requestJson } from "../lib/api";
import { buildStreamUrl } from "../lib/streamConfig";
import type { StreamConfig } from "../types/match";

interface LeaderboardPanelProps {
  apiBaseUrl: string;
  matchId: string;
  streamConfig: StreamConfig;
}

interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
}

export function LeaderboardPanel({
  apiBaseUrl,
  matchId,
  streamConfig,
}: LeaderboardPanelProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    if (entries.length > 0) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    void requestJson<{ leaderboard: LeaderboardEntry[] }>(
      apiBaseUrl,
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
      { signal: controller.signal },
    ).then((result) => {
      setEntries(result.leaderboard);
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
  }, [apiBaseUrl, matchId, refreshKey]);

  useEffect(() => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(buildStreamUrl(streamConfig, 0));
    } catch {
      return;
    }
    socket.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      try {
        const payload: unknown = JSON.parse(event.data);
        if (
          typeof payload === "object" &&
          payload !== null &&
          "type" in payload &&
          payload.type === "leaderboard"
        ) {
          refresh();
        }
      } catch {
        // Non-JSON match events are ignored by this screen.
      }
    };
    return () => socket.close(1000, "Leaderboard screen closed");
  }, [refresh, streamConfig]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">Match standings</p>
          <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            Predictions leaderboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">Standings update when an over is scored.</p>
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

      {error && (
        <div role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {loading ? (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          Loading standings...
        </p>
      ) : error && entries.length === 0 ? (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          Standings could not be loaded. Use Refresh to try again.
        </p>
      ) : entries.length === 0 ? (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          No predictions have been scored yet. Be the first to predict an over.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[24rem] border-collapse text-left text-sm">
            <caption className="sr-only">Prediction points and totals for this match</caption>
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-3 font-semibold">Rank</th>
                <th scope="col" className="px-3 py-3 font-semibold">Player</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Points</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Picks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((entry) => (
                <tr key={entry.userId} className={entry.rank === 1 ? "bg-emerald-50/70" : ""}>
                  <th scope="row" className="px-3 py-3 font-bold tabular-nums text-slate-700">
                    {entry.rank}
                  </th>
                  <td className="max-w-48 truncate px-3 py-3 font-semibold text-slate-900">
                    {entry.name}
                  </td>
                  <td className="px-3 py-3 text-right font-bold tabular-nums text-emerald-800">
                    {entry.points}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                    {entry.predictions}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
