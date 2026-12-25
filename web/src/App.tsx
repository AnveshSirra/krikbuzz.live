import { useMemo } from "react";
import { CommentaryFeed } from "./components/CommentaryFeed";
import { CurrentOverStrip } from "./components/CurrentOverStrip";
import { MatchHeader } from "./components/MatchHeader";
import { useMatchStream } from "./hooks/useMatchStream";
import { resolveStreamConfig } from "./lib/streamConfig";
import { getCurrentOverBalls } from "./lib/streamParser";

export function App() {
  const config = useMemo(() => resolveStreamConfig(), []);
  const stream = useMatchStream(config);
  const latestBall = stream.deliveries[0] ?? null;
  const currentOver = useMemo(
    () => getCurrentOverBalls(stream.deliveries),
    [stream.deliveries],
  );

  return (
    <div className="flex min-h-dvh flex-col bg-[#f3f5f4] text-slate-900">
      <MatchHeader
        matchId={config.matchId}
        scorecard={stream.scorecard}
        latestBall={latestBall}
        status={stream.status}
        paused={stream.paused}
        reconnectAttempt={stream.reconnectAttempt}
        onPause={stream.pause}
        onResume={stream.resume}
        onReconnect={stream.reconnect}
      />

      <main className="mx-auto w-full max-w-2xl flex-1 px-3 py-3 sm:px-5 sm:py-5 lg:max-w-5xl">
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[320px_1fr] lg:items-start lg:gap-5">
          {/* Over strip + stream telemetry rail (stacks cleanly on mobile, sticky on desktop) */}
          <div className="space-y-3 lg:sticky lg:top-[92px]">
            {currentOver && (
              <CurrentOverStrip
                innings={currentOver.innings}
                overNumber={currentOver.overNumber}
                balls={currentOver.balls}
              />
            )}

            <div className="hidden rounded-2xl bg-white p-3.5 text-xs text-slate-600 shadow-xs ring-1 ring-slate-200/80 lg:block">
              <h2 className="mb-2 text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                Stream telemetry
              </h2>
              <dl className="space-y-1.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Match ID</dt>
                  <dd className="font-mono font-medium text-slate-700">{config.matchId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Last seq</dt>
                  <dd className="font-mono font-medium text-slate-700">{stream.lastSeq}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Unique balls</dt>
                  <dd className="font-medium text-slate-700">{stream.receivedCount}</dd>
                </div>
                {stream.ignoredMalformedCount > 0 && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Ignored frames</dt>
                    <dd className="font-medium text-amber-700">
                      {stream.ignoredMalformedCount}
                    </dd>
                  </div>
                )}
              </dl>
              <p className="mt-3 break-all rounded-lg bg-slate-50 p-2 font-mono text-[10px] text-slate-500">
                {stream.activeUrl}
              </p>
            </div>
          </div>

          {/* Primary newest-first commentary feed */}
          <CommentaryFeed
            deliveries={stream.deliveries}
            status={stream.status}
            matchId={config.matchId}
          />
        </div>
      </main>

      <footer className="border-t border-slate-200/70 bg-white/70 px-3.5 py-2.5 text-[11px] text-slate-500 lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 tabular-nums">
          <span className="truncate font-mono">
            seq {stream.lastSeq} · {stream.receivedCount} balls
          </span>
          {stream.ignoredMalformedCount > 0 ? (
            <span className="shrink-0 font-medium text-amber-700">
              {stream.ignoredMalformedCount} skipped
            </span>
          ) : (
            <span className="shrink-0 text-slate-400">krikbuzz.live</span>
          )}
        </div>
      </footer>
    </div>
  );
}

export default App;
