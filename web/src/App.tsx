import { useEffect, useMemo, useState } from "react";
import { AccountPanel } from "./components/AccountPanel";
import { AskMatchPanel } from "./components/AskMatchPanel";
import { ChatPanel } from "./components/ChatPanel";
import { LeaderboardPanel } from "./components/LeaderboardPanel";
import { MatchHeader } from "./components/MatchHeader";
import { MatchTabs } from "./components/MatchTabs";
import { BottomBar, type SectionId } from "./components/NavigationBars";
import { PredictionsPanel } from "./components/PredictionsPanel";
import { TopBar } from "./components/TopBar";
import { buildLiveSnapshot, type LiveMatchDetails } from "./data/liveMatch";
import { useMatchStream } from "./hooks/useMatchStream";
import {
  getUserFacingError,
  requestJson,
  resolveApiBaseUrl,
  type AuthSession,
} from "./lib/api";
import { resolveStreamConfig } from "./lib/streamConfig";
import type { Scorecard } from "./types/match";

const SESSION_STORAGE_KEY = "krikbuzz.auth.session";

interface MatchDetails extends LiveMatchDetails {
  currentInnings: number;
}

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
  const config = useMemo(() => ({ ...resolveStreamConfig(), matchId: "demo" }), []);
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(config.wsBaseUrl), [config.wsBaseUrl]);
  const stream = useMatchStream(config);
  const [section, setSection] = useState<SectionId>("match");
  const [session, setSession] = useState<AuthSession | null>(readAuthSession);
  const [details, setDetails] = useState<MatchDetails | null>(null);
  const [matchLoading, setMatchLoading] = useState(true);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchLoadKey, setMatchLoadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setMatchLoading(true);
    setMatchError(null);
    void requestJson<{ match: MatchDetails }>(
      apiBaseUrl,
      `/api/matches/${encodeURIComponent(config.matchId)}`,
      { signal: controller.signal },
    ).then((result) => {
      if (!controller.signal.aborted) setDetails(result.match);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setMatchError(getUserFacingError(error));
    }).finally(() => {
      if (!controller.signal.aborted) setMatchLoading(false);
    });
    return () => controller.abort();
  }, [apiBaseUrl, config.matchId, matchLoadKey]);

  const liveData = useMemo(() => {
    try {
      return {
        ...buildLiveSnapshot(stream.deliveries, config.matchId, details),
        error: false as const,
      };
    } catch (error) {
      console.error("Unable to build a live match snapshot from the delivery stream.", error);
      return { snapshot: null, canonical: [], error: true as const };
    }
  }, [stream.deliveries, config.matchId, details]);

  const latestBall = stream.deliveries[0] ?? null;
  const activeInnings = liveData.snapshot?.innings.find(
    (innings) => innings.innings === liveData.snapshot?.activeInnings,
  );
  const scorecard: Scorecard | null = activeInnings && stream.deliveries.length > 0
    ? {
        runs: activeInnings.runs,
        wickets: activeInnings.wickets,
        legalBalls: activeInnings.legalBalls,
        overs: activeInnings.overs,
        runRate: activeInnings.metrics.crr,
        innings: activeInnings.innings,
      }
    : stream.scorecard;
  const recentBalls = latestBall
    ? stream.deliveries
        .filter((ball) => ball.innings === latestBall.innings)
        .slice(0, 6)
        .reverse()
    : [];
  const splashVisible = matchLoading && stream.status === "connecting";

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

  if (splashVisible) {
    return (
      <main className="grid min-h-dvh place-items-center bg-white" aria-live="polite" role="status">
        <div className="flex items-center gap-3 animate-brand-blink">
          <svg aria-hidden="true" viewBox="0 0 44 44" className="h-11 w-11">
            <circle cx="22" cy="22" r="21" fill="#009270" />
            <path d="M13 10c8 6 8 18 0 24m7-26c8 7 8 20 0 28" stroke="white" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <circle cx="30" cy="22" r="2.7" fill="#E63946" />
          </svg>
          <span className="text-2xl font-extrabold tracking-tight text-slate-950">Krikbuzz <span className="text-[#009270]">Live</span></span>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-dvh overflow-x-hidden bg-white text-slate-900">
      <TopBar accountPanel={accountPanel} />
      <main className="mx-auto w-full max-w-3xl space-y-3 px-3 pb-24 pt-3 sm:px-5 sm:pt-4">
        <MatchHeader
          title={details?.title ?? ""}
          teamA={details?.teamA ?? ""}
          teamB={details?.teamB ?? ""}
          scorecard={scorecard}
          latestBall={latestBall}
          recentBalls={recentBalls}
          status={stream.status}
          onReconnect={stream.reconnect}
        />

        {section === "match" && (
          <MatchTabs
            snapshot={liveData.snapshot}
            deliveries={stream.deliveries}
            details={details}
            matchId={config.matchId}
            connection={stream.status}
            animatedDeliveryKey={stream.liveDelivery?.key ?? null}
            loading={matchLoading}
            error={matchError}
            onRetry={() => setMatchLoadKey((value) => value + 1)}
            apiBaseUrl={apiBaseUrl}
          />
        )}

        {section === "predict" && (
          <PredictionsPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            token={session?.token ?? null}
            lastSeq={stream.lastSeq}
            deliveries={stream.deliveries}
            match={details}
            onRetryMatch={() => setMatchLoadKey((value) => value + 1)}
            matchError={matchError}
          />
        )}

        {section === "chat" && (
          <ChatPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            token={session?.token ?? null}
            liveMessages={stream.chatMessages}
            deletedMessageIds={stream.deletedChatMessageIds}
            connectionStatus={stream.status}
          />
        )}

        {section === "ask" && <AskMatchPanel apiBaseUrl={apiBaseUrl} matchId={config.matchId} />}

        {section === "leaderboard" && (
          <LeaderboardPanel
            apiBaseUrl={apiBaseUrl}
            matchId={config.matchId}
            revision={stream.leaderboardRevision}
          />
        )}
      </main>
      <BottomBar section={section} onSelect={setSection} />
    </div>
  );
}

export default App;
