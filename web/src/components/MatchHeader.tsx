import { formatDeliveryOverBall } from "../lib/streamParser";
import type { BallDelivery, ConnectionStatus, Scorecard } from "../types/match";

interface MatchHeaderProps {
  matchId: string;
  scorecard: Scorecard | null;
  latestBall: BallDelivery | null;
  status: ConnectionStatus;
  paused: boolean;
  reconnectAttempt: number;
  onPause: () => void;
  onResume: () => void;
  onReconnect: () => void;
}

const STATUS_META: Record<
  ConnectionStatus,
  { label: string; dotClass: string; pillClass: string }
> = {
  connecting: {
    label: "Connecting",
    dotClass: "bg-amber-400 animate-pulse",
    pillClass: "bg-amber-300/15 text-amber-100 ring-amber-300/30",
  },
  live: {
    label: "Live",
    dotClass: "bg-emerald-400 animate-pulse",
    pillClass: "bg-emerald-500/15 text-emerald-200 ring-emerald-400/35",
  },
  reconnecting: {
    label: "Reconnecting",
    dotClass: "bg-orange-400 animate-pulse",
    pillClass: "bg-orange-300/15 text-orange-100 ring-orange-300/35",
  },
  closed: {
    label: "Closed",
    dotClass: "bg-slate-400",
    pillClass: "bg-slate-500/20 text-slate-200 ring-slate-400/30",
  },
};

export function MatchHeader({
  matchId,
  scorecard,
  latestBall,
  status,
  paused,
  reconnectAttempt,
  onPause,
  onResume,
  onReconnect,
}: MatchHeaderProps) {
  const statusMeta = STATUS_META[status];
  const runs = scorecard?.runs ?? 0;
  const wickets = scorecard?.wickets ?? 0;
  const hasData = scorecard !== null || latestBall !== null;

  const displayOvers = latestBall
    ? formatDeliveryOverBall(latestBall)
    : (scorecard?.overs ?? "0.0");
  const legalOvers = scorecard?.overs;
  const showLegalOversNote =
    legalOvers !== undefined && latestBall !== null && legalOvers !== displayOvers;

  const runRate =
    scorecard?.runRate !== undefined && Number.isFinite(scorecard.runRate)
      ? scorecard.runRate.toFixed(2)
      : null;

  const innings = latestBall?.innings ?? scorecard?.innings ?? null;

  return (
    <header className="relative isolate overflow-hidden rounded-2xl bg-pitch-900 text-white shadow-lg shadow-pitch-900/10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_10%,rgba(52,122,91,.38),transparent_42%),linear-gradient(115deg,#0b1f1a_15%,#12332a_65%,#0b1f1a)]" />
        <svg viewBox="0 0 360 200" className="absolute -right-7 -top-10 h-48 w-80 opacity-[0.12]" fill="none">
          <circle cx="250" cy="48" r="105" stroke="#e8d7a8" strokeWidth="1" />
          <circle cx="250" cy="48" r="82" stroke="#e8d7a8" strokeWidth="1" strokeDasharray="3 7" />
          <path d="M225 -10c24 25 24 92 0 118m51-118c-24 25-24 92 0 118" stroke="#f8f4e9" strokeWidth="2" strokeDasharray="5 6" />
          <path d="M0 154c66-22 136-22 204 0s108 22 156 0" stroke="#9bd1ae" strokeWidth="1" />
          <path d="M0 170c66-22 136-22 204 0s108 22 156 0" stroke="#9bd1ae" strokeWidth="1" />
        </svg>
      </div>
      <div className="relative z-10 mx-auto w-full max-w-2xl px-3.5 py-2.5 sm:px-5 lg:max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-display text-xl font-bold tracking-wide text-white">
              {matchId === "demo" ? "LIVE MATCH" : "MATCH CENTRE"}
            </span>
            <span className="max-w-28 shrink-0 truncate rounded-md bg-white/10 px-2 py-1 font-mono text-[10px] font-medium text-emerald-100 ring-1 ring-white/10 sm:max-w-none">
              {matchId}
            </span>
            {innings !== null && (
              <span className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-200 tabular-nums">
                Inn {innings}
              </span>
            )}
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${statusMeta.pillClass}`}
            role="status"
            aria-live="polite"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
            <span>
              {paused ? "Paused" : statusMeta.label}
              {!paused && status === "reconnecting" && reconnectAttempt > 1
                ? ` #${reconnectAttempt}`
                : ""}
            </span>
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <div
              aria-label={hasData ? `${runs} runs, ${wickets} wickets` : "Score loading"}
              aria-live="polite"
              aria-atomic="true"
              className="font-display text-[36px] leading-none font-bold tracking-tight tabular-nums sm:text-4xl"
            >
              {hasData ? (
                <>
                  {runs}
                  <span className="text-emerald-300/90">/</span>
                  {wickets}
                </>
              ) : (
                <span className="text-white/40">--/--</span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-emerald-100/80 tabular-nums">
              <span className="font-semibold text-white">
                {displayOvers} <span className="font-normal text-emerald-200/75">ov</span>
              </span>
              {showLegalOversNote && (
                <span className="hidden text-[11px] text-emerald-200/60 sm:inline">
                  ({legalOvers} legal)
                </span>
              )}
              {runRate !== null && (
                <span className="text-[11px] text-emerald-200/80">
                  CRR <span className="font-semibold text-white">{runRate}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {paused ? (
              <button
                type="button"
                onClick={onResume}
                className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-emerald-300 px-3 text-xs font-bold text-pitch-950 transition active:scale-[0.98] hover:bg-emerald-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label="Resume live stream"
              >
                <svg className="h-3 w-3" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path d="M4 2.5v11l9-5.5-9-5.5Z" />
                </svg>
                Resume
              </button>
            ) : (
              <button
                type="button"
                onClick={onPause}
                className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white ring-1 ring-white/15 transition active:scale-[0.98] hover:bg-white/15 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
                aria-label="Pause live stream"
              >
                <svg className="h-3 w-3" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path d="M3 2.5h3.5v11H3v-11Zm6.5 0H13v11H9.5v-11Z" />
                </svg>
                Pause
              </button>
            )}

            <button
              type="button"
              onClick={onReconnect}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl bg-white/10 p-1.5 text-emerald-100 ring-1 ring-white/15 transition active:scale-[0.98] hover:bg-white/15 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
              aria-label="Reconnect stream"
              title="Reconnect"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
