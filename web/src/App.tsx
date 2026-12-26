import { useMemo, useState } from "react";
import { AccountPanel } from "./components/AccountPanel";
import { AskMatchPanel } from "./components/AskMatchPanel";
import { ChatPanel } from "./components/ChatPanel";
import { CommentaryFeed } from "./components/CommentaryFeed";
import { CurrentOverStrip } from "./components/CurrentOverStrip";
import { InningsSummaryPanel } from "./components/InningsSummaryPanel";
import { LeaderboardPanel } from "./components/LeaderboardPanel";
import { MatchHeader } from "./components/MatchHeader";
import { PredictionsPanel } from "./components/PredictionsPanel";
import { useMatchStream } from "./hooks/useMatchStream";
import { resolveApiBaseUrl, type AuthSession } from "./lib/api";
import { resolveStreamConfig } from "./lib/streamConfig";
import { getCurrentOverBalls } from "./lib/streamParser";

type MatchScreen = "live" | "summary" | "predictions" | "leaderboard" | "chat" | "ask";

const SCREENS: { id: MatchScreen; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "summary", label: "Summary" },
  { id: "predictions", label: "Predict" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "chat", label: "Chat" },
  { id: "ask", label: "Ask match" },
];

export function App() {
  const config = useMemo(() => resolveStreamConfig(), []);
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(config.wsBaseUrl), [config.wsBaseUrl]);
  const stream = useMatchStream(config);
  const [activeScreen, setActiveScreen] = useState<MatchScreen>("live");
  const [session, setSession] = useState<AuthSession | null>(null);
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

      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-3 py-1.5 sm:px-5">
          <nav
            aria-label="Match centre"
            className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto"
          >
            {SCREENS.map((screen) => (
              <button
                type="button"
                key={screen.id}
                aria-current={activeScreen === screen.id ? "page" : undefined}
                onClick={() => setActiveScreen(screen.id)}
                className={`min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700 sm:px-4 ${
                  activeScreen === screen.id
                    ? "bg-pitch-800 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                }`}
              >
                {screen.label}
              </button>
            ))}
          </nav>
          <AccountPanel
            apiBaseUrl={apiBaseUrl}
            session={session}
            onSignIn={setSession}
            onSignOut={() => setSession(null)}
          />
        </div>
      </div>

      <main className="mx-auto w-full max-w-2xl flex-1 px-3 py-3 sm:px-5 sm:py-5 lg:max-w-5xl">
        {activeScreen === "live" && (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[320px_1fr] lg:items-start lg:gap-5">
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

            <CommentaryFeed
              deliveries={stream.deliveries}
              status={stream.status}
              paused={stream.paused}
              matchId={config.matchId}
            />
          </div>
        )}
        {activeScreen === "summary" && (
          <InningsSummaryPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            lastSeq={stream.lastSeq}
          />
        )}
        {activeScreen === "predictions" && (
          <PredictionsPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            token={session?.token ?? null}
          />
        )}
        {activeScreen === "leaderboard" && (
          <LeaderboardPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            streamConfig={config}
          />
        )}
        {activeScreen === "chat" && (
          <ChatPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            streamConfig={config}
            token={session?.token ?? null}
          />
        )}
        {activeScreen === "ask" && (
          <AskMatchPanel apiBaseUrl={apiBaseUrl} matchId={config.matchId} />
        )}
      </main>

      <footer
        aria-live="polite"
        aria-atomic="true"
        className="border-t border-slate-200/70 bg-white/70 px-3.5 py-2.5 text-[11px] text-slate-500 lg:hidden"
      >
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
