import { useEffect, useMemo, useState } from "react";
import { AccountPanel } from "./components/AccountPanel";
import { AnalyticsView } from "./components/AnalyticsView";
import { AskMatchPanel } from "./components/AskMatchPanel";
import { ChatPanel } from "./components/ChatPanel";
import { CommentaryFeed } from "./components/CommentaryFeed";
import { CompletedFinalView } from "./components/CompletedFinalView";
import { CompletedMatchesView } from "./components/CompletedMatchesView";
import { CurrentOverStrip } from "./components/CurrentOverStrip";
import { InningsSummaryPanel } from "./components/InningsSummaryPanel";
import { LeaderboardPanel } from "./components/LeaderboardPanel";
import { LiveMatchSummary } from "./components/LiveMatchSummary";
import { MatchHeader } from "./components/MatchHeader";
import { BottomBar, SideBar, type MatchMode, type SectionId } from "./components/NavigationBars";
import { PredictionsPanel } from "./components/PredictionsPanel";
import { ScorecardView } from "./components/ScorecardView";
import { TopBar } from "./components/TopBar";
import {
  IPL_2025_FINAL_DELIVERY_COUNT,
  createIpl2025FinalSnapshot,
  getIpl2025FinalDeliveries,
} from "./data/ipl2025Final";
import { buildLiveSnapshot } from "./data/liveMatch";
import { useMatchReplay } from "./hooks/useMatchReplay";
import { useMatchStream } from "./hooks/useMatchStream";
import { resolveApiBaseUrl, type AuthSession } from "./lib/api";
import { resolveStreamConfig } from "./lib/streamConfig";
import { getCurrentOverBalls } from "./lib/streamParser";

const SESSION_STORAGE_KEY = "krikbuzz.auth.session";

function isAuthSession(value: unknown): value is AuthSession {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<AuthSession>;
  const user = candidate.user;
  return (
    typeof candidate.token === "string" &&
    typeof user === "object" &&
    user !== null &&
    typeof user.id === "string" &&
    typeof user.name === "string" &&
    typeof user.email === "string" &&
    (user.role === "fan" || user.role === "admin" || user.role === "moderator")
  );
}

function readAuthSession(): AuthSession | null {
  try {
    const stored = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (isAuthSession(parsed)) return parsed;
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    return null;
  } catch (error) {
    console.error("Unable to restore the saved sign-in session.", error);
    return null;
  }
}

export function App() {
  const config = useMemo(() => resolveStreamConfig(), []);
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(config.wsBaseUrl), [config.wsBaseUrl]);
  const stream = useMatchStream(config);
  const [section, setSection] = useState<SectionId>("live");
  const [matchMode, setMatchMode] = useState<MatchMode>("live");
  const [session, setSession] = useState<AuthSession | null>(readAuthSession);
  const [sidebarOpen, setSidebarOpen] = useState(
    () => window.matchMedia("(min-width: 1024px)").matches,
  );
  const [celebration, setCelebration] = useState<{ key: string; label: string } | null>(null);

  const liveData = useMemo(() => {
    try {
      return { ...buildLiveSnapshot(stream.deliveries, config.matchId), error: false as const };
    } catch (error) {
      console.error("Unable to build a live match snapshot from the delivery stream.", error);
      return { snapshot: null, error: true as const };
    }
  }, [stream.deliveries, config.matchId]);
  const latestBall = stream.deliveries[0] ?? null;
  const currentOver = useMemo(
    () => getCurrentOverBalls(stream.deliveries),
    [stream.deliveries],
  );

  useEffect(() => {
    const ball = stream.liveDelivery;
    if (!ball) return;
    const label = ball.wicket_type
      ? `WICKET · ${ball.dismissed_player ?? "A batter"} is out`
      : ball.runs_off_bat === 6
        ? `SIX · ${ball.striker ?? "The batter"} clears the rope`
        : ball.runs_off_bat === 4
          ? `FOUR · ${ball.striker ?? "The batter"} finds the boundary`
          : null;
    if (!label) return;
    setCelebration({ key: ball.key, label });
    const timeout = window.setTimeout(() => setCelebration(null), 4_500);
    return () => window.clearTimeout(timeout);
  }, [stream.liveDelivery]);

  const finalDeliveries = useMemo(() => getIpl2025FinalDeliveries(), []);
  const replay = useMatchReplay(IPL_2025_FINAL_DELIVERY_COUNT);
  const finalSnapshot = useMemo(
    () => createIpl2025FinalSnapshot(replay.position),
    [replay.position],
  );

  const activeSnapshot = matchMode === "live" ? liveData.snapshot : finalSnapshot;
  const handleSelect = (option: SectionId) => {
    setSection(option);
    setSidebarOpen(false);
    if (option === "live") {
      setMatchMode("live");
    } else if (option === "completed" || option === "final") {
      setMatchMode("completed");
    }
  };

  const accountPanel = (
    <AccountPanel
      apiBaseUrl={apiBaseUrl}
      session={session}
      onSignIn={(nextSession) => {
        setSession(nextSession);
        try {
          window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession));
        } catch (error) {
          console.error("Unable to persist the sign-in session.", error);
        }
      }}
      onSignOut={() => {
        setSession(null);
        try {
          window.localStorage.removeItem(SESSION_STORAGE_KEY);
        } catch (error) {
          console.error("Unable to clear the saved sign-in session.", error);
        }
      }}
    />
  );

  return (
    <div className="flex min-h-dvh flex-col overflow-x-hidden bg-[#f3f5f4] text-slate-900">
      <TopBar
        accountPanel={accountPanel}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-x-0 bottom-0 top-14 z-40 bg-slate-950/35 lg:hidden"
        />
      )}

      <div className="flex min-h-0 flex-1">
        <SideBar
          section={section}
          matchMode={matchMode}
          onSelect={handleSelect}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-3 py-4 sm:px-5 sm:py-5 lg:max-w-5xl">
            {celebration && (
              <div
                key={celebration.key}
                role="status"
                aria-live="polite"
                className="fixed right-3 top-16 z-[60] flex max-w-[calc(100vw-1.5rem)] items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-bold text-slate-900 shadow-xl animate-ball-enter sm:right-6"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span>{celebration.label}</span>
                <button
                  type="button"
                  aria-label="Dismiss celebration"
                  onClick={() => setCelebration(null)}
                  className="ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  ×
                </button>
              </div>
            )}
            {matchMode === "live" && liveData.error && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              >
                Live scorecard data is temporarily unavailable because the delivery stream could not
                be replayed. The live feed remains connected; try switching views or reconnecting.
              </div>
            )}
            {section === "live" && (
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[320px_1fr] lg:items-start lg:gap-5">
                <div className="space-y-3 lg:sticky lg:top-4">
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

                <div className="space-y-3">
                  <div className="space-y-3">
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
                    <LiveMatchSummary snapshot={liveData.snapshot} />
                    <InningsSummaryPanel
                      apiBaseUrl={apiBaseUrl}
                      matchId={config.matchId}
                      lastSeq={stream.lastSeq}
                    />
                  </div>
                  <CommentaryFeed
                    deliveries={stream.deliveries}
                    status={stream.status}
                    paused={stream.paused}
                    matchId={config.matchId}
                    animatedDeliveryKey={stream.liveDelivery?.key}
                  />
                </div>
              </div>
            )}

            {section === "completed" && (
              <CompletedMatchesView onOpenMatch={handleSelect} />
            )}

            {section === "final" && (
              <CompletedFinalView
                snapshot={finalSnapshot}
                deliveries={finalDeliveries}
                position={replay.position}
                total={IPL_2025_FINAL_DELIVERY_COUNT}
                playing={replay.playing}
                speed={replay.speed}
                onToggle={replay.toggle}
                onReset={replay.reset}
                onFinish={replay.finish}
                onStepBack={replay.stepBack}
                onStepForward={replay.stepForward}
                onSeek={replay.seek}
                onSpeedChange={replay.setSpeed}
              />
            )}

            {section === "scorecard" && (
              <div className="space-y-3.5">
                {activeSnapshot ? (
                  <ScorecardView snapshot={activeSnapshot} />
                ) : (
                  <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                    Live scorecard data is temporarily unavailable.
                  </p>
                )}
                {matchMode === "live" && liveData.snapshot && (
                  <InningsSummaryPanel
                    apiBaseUrl={apiBaseUrl}
                    matchId={config.matchId}
                    lastSeq={stream.lastSeq}
                  />
                )}
              </div>
            )}

            {section === "analytics" &&
              (activeSnapshot ? (
                <AnalyticsView snapshot={activeSnapshot} />
              ) : (
                <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  Live analytics are temporarily unavailable because the delivery stream could not
                  be replayed.
                </p>
              ))}

            {section === "summary" && (
              <div className="space-y-4">
                <LiveMatchSummary snapshot={activeSnapshot} />
                {matchMode === "live" && liveData.snapshot && (
                  <InningsSummaryPanel
                    apiBaseUrl={apiBaseUrl}
                    matchId={config.matchId}
                    lastSeq={stream.lastSeq}
                  />
                )}
              </div>
            )}

            {section === "chat" && (
              <div className="space-y-3.5">
                <ChatPanel
                  apiBaseUrl={apiBaseUrl}
                  matchId={config.matchId}
                  streamConfig={config}
                  token={session?.token ?? null}
                />
                <PredictionsPanel
                  apiBaseUrl={apiBaseUrl}
                  matchId={config.matchId}
                  token={session?.token ?? null}
                />
              </div>
            )}

            {section === "ask" && (
              <AskMatchPanel apiBaseUrl={apiBaseUrl} matchId={config.matchId} />
            )}

            {section === "standings" && (
              <LeaderboardPanel
                apiBaseUrl={apiBaseUrl}
                matchId={config.matchId}
                streamConfig={config}
              />
            )}
          </main>

          <BottomBar section={section} matchMode={matchMode} onSelect={handleSelect} />
        </div>
      </div>
    </div>
  );
}

export default App;
