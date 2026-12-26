import { useMemo, useState } from "react";
import { AccountPanel } from "./components/AccountPanel";
import { AnalyticsView } from "./components/AnalyticsView";
import { AskMatchPanel } from "./components/AskMatchPanel";
import { ChatPanel } from "./components/ChatPanel";
import { CommentaryFeed } from "./components/CommentaryFeed";
import { CompletedFinalView } from "./components/CompletedFinalView";
import { CompletedMatchesView } from "./components/CompletedMatchesView";
import { CurrentOverStrip } from "./components/CurrentOverStrip";
import { InningsSummaryPanel } from "./components/InningsSummaryPanel";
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

export function App() {
  const config = useMemo(() => resolveStreamConfig(), []);
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(config.wsBaseUrl), [config.wsBaseUrl]);
  const stream = useMatchStream(config);
  const [section, setSection] = useState<SectionId>("live");
  const [matchMode, setMatchMode] = useState<MatchMode>("live");
  const [session, setSession] = useState<AuthSession | null>(null);

  const liveData = useMemo(
    () => buildLiveSnapshot(stream.deliveries, config.matchId),
    [stream.deliveries, config.matchId],
  );
  const latestBall = stream.deliveries[0] ?? null;
  const currentOver = useMemo(
    () => getCurrentOverBalls(stream.deliveries),
    [stream.deliveries],
  );

  const finalDeliveries = useMemo(() => getIpl2025FinalDeliveries(), []);
  const replay = useMatchReplay(IPL_2025_FINAL_DELIVERY_COUNT);
  const finalSnapshot = useMemo(
    () => createIpl2025FinalSnapshot(replay.position),
    [replay.position],
  );

  const activeSnapshot = matchMode === "live" ? liveData.snapshot : finalSnapshot;
  const handleSelect = (option: SectionId) => {
    setSection(option);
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
      onSignIn={setSession}
      onSignOut={() => setSession(null)}
    />
  );

  return (
    <div className="flex min-h-dvh flex-col overflow-x-hidden bg-[#f3f5f4] text-slate-900">
      <TopBar />

      <div className="flex min-h-0 flex-1">
        <SideBar
          section={section}
          matchMode={matchMode}
          onSelect={handleSelect}
          accountPanel={accountPanel}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
            {accountPanel}
          </div>

          <main className="mx-auto w-full max-w-2xl flex-1 px-3 py-3 sm:px-5 sm:py-5 lg:max-w-5xl">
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
                  <CommentaryFeed
                    deliveries={stream.deliveries}
                    status={stream.status}
                    paused={stream.paused}
                    matchId={config.matchId}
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
                <ScorecardView snapshot={activeSnapshot} />
                {matchMode === "live" && (
                  <InningsSummaryPanel
                    apiBaseUrl={apiBaseUrl}
                    matchId={config.matchId}
                    lastSeq={stream.lastSeq}
                  />
                )}
              </div>
            )}

            {section === "analytics" && <AnalyticsView snapshot={activeSnapshot} />}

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
          </main>

          <BottomBar section={section} matchMode={matchMode} onSelect={handleSelect} />
        </div>
      </div>
    </div>
  );
}

export default App;
