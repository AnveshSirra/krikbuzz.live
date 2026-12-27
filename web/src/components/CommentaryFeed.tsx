import {
  formatDeliveryOverBall,
  getBallChipMeta,
  type BallChipTone,
} from "../lib/streamParser";
import type { BallDelivery, ConnectionStatus } from "../types/match";

interface CommentaryFeedProps {
  deliveries: BallDelivery[];
  status: ConnectionStatus;
  paused: boolean;
  matchId: string;
  animatedDeliveryKey?: string | null;
}

const BADGE_STYLES: Record<BallChipTone, string> = {
  dot: "bg-slate-100 text-slate-600 ring-slate-200",
  run: "bg-sky-50 text-sky-900 ring-sky-200",
  four: "bg-sky-600 text-white ring-sky-700/60",
  six: "bg-violet-600 text-white ring-violet-700/60",
  extra: "bg-amber-100 text-amber-800 ring-amber-300",
  wicket: "bg-rose-600 text-white ring-rose-700/60",
};

const CARD_ACCENT_STYLES: Record<BallChipTone, string> = {
  dot: "border-l-slate-200 bg-white",
  run: "border-l-slate-300 bg-white",
  four: "border-l-sky-500 bg-sky-50/45",
  six: "border-l-emerald-500 bg-emerald-50/50",
  extra: "border-l-amber-400 bg-amber-50/35",
  wicket: "border-l-rose-600 bg-rose-50/60",
};

function formatWicketType(raw: string): string {
  return raw.replace(/_/g, " ");
}

export function CommentaryFeed({
  deliveries,
  status,
  paused,
  matchId,
  animatedDeliveryKey = null,
}: CommentaryFeedProps) {
  if (deliveries.length === 0) {
    const waitingForConnection = status === "connecting" || status === "reconnecting";
    return (
      <section
        aria-live="polite"
        className="rounded-2xl bg-white p-6 text-center shadow-xs ring-1 ring-slate-200/80"
      >
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          {waitingForConnection ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          ) : (
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
          )}
        </div>
        <h2 className="text-sm font-semibold text-slate-900">
          {waitingForConnection
            ? "Connecting to the live feed"
            : paused
              ? "Stream paused"
              : status === "closed"
                ? "Live feed unavailable"
                : "No deliveries yet"}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {paused
            ? "Resume the feed or reconnect to receive ball-by-ball updates."
            : status === "closed"
              ? "Reconnect to try the live feed again."
              : `Connected to match "${matchId}". New balls will appear here newest-first.`}
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Ball-by-ball commentary"
      aria-live="polite"
      aria-relevant="additions text"
      aria-atomic="false"
      className="space-y-2.5"
    >
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-xs font-bold tracking-wide text-slate-600 uppercase">
          Ball-by-ball
        </h2>
        <span className="text-[11px] font-medium text-slate-400 tabular-nums">
          Newest first · {deliveries.length} shown
        </span>
      </div>

      <ol className="space-y-2">
        {deliveries.map((ball) => {
          const meta = getBallChipMeta(ball);
          const totalRuns = ball.runs_off_bat + ball.extras;
          const strikerLabel = ball.striker;
          const bowlerLabel = ball.bowler;
          const isWicket = ball.wicket_type !== null;
          const isBoundary = !isWicket && (ball.runs_off_bat === 4 || ball.runs_off_bat === 6);

          return (
            <li
              key={ball.key}
              className={`rounded-xl border border-slate-200/80 border-l-4 p-3 shadow-xs transition-colors ${
                CARD_ACCENT_STYLES[meta.tone]
              } ${ball.key === animatedDeliveryKey ? "animate-ball-enter" : ""}`}
            >
              <div className="flex items-start gap-3">
                {/* Left column: over.ball + result badge */}
                <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span className="text-xs font-bold text-slate-700 tabular-nums">
                    {formatDeliveryOverBall(ball)}
                  </span>
                  <span
                    className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums ring-1 ${BADGE_STYLES[meta.tone]}`}
                  >
                    {meta.label}
                  </span>
                </div>

                {/* Right column: matchup, highlights, commentary */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    {(bowlerLabel || strikerLabel) && (
                      <p className="min-w-0 truncate text-xs text-slate-600">
                        {bowlerLabel && <span className="font-semibold text-slate-900">{bowlerLabel}</span>}
                        {bowlerLabel && strikerLabel && <span className="mx-1 text-slate-400">to</span>}
                        {strikerLabel && <span className="font-semibold text-slate-900">{strikerLabel}</span>}
                      </p>
                    )}

                    <div className="flex shrink-0 items-center gap-1.5">
                      {ball.innings > 1 && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
                          Inn {ball.innings}
                        </span>
                      )}
                      <span className="rounded bg-slate-900/5 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                        {totalRuns} {totalRuns === 1 ? "run" : "runs"}
                        {ball.extras > 0 ? (
                          <span className="ml-1 font-normal text-amber-700">
                            ({ball.runs_off_bat}+{ball.extras}e)
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </div>

                  {isWicket && (
                    <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-md bg-rose-600/10 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-600/20">
                      <span className="uppercase tracking-wide">Out</span>
                      {(ball.dismissed_player || strikerLabel) && (
                        <>
                          <span>·</span>
                          <span>{ball.dismissed_player ?? strikerLabel}</span>
                        </>
                      )}
                      <span className="rounded bg-rose-600/15 px-1 py-0.2 capitalize">
                        {formatWicketType(ball.wicket_type!)}
                      </span>
                    </div>
                  )}

                  {isBoundary && (
                    <div
                      className={`mt-1.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                        ball.runs_off_bat === 6
                          ? "bg-emerald-600/12 text-emerald-700"
                          : "bg-sky-600/12 text-sky-700"
                      }`}
                    >
                      {ball.runs_off_bat === 6 ? "SIX" : "FOUR"}
                    </div>
                  )}

                  {ball.commentary && (
                    <p className="mt-1.5 text-[13px] leading-snug text-slate-700">
                      {ball.commentary}
                      {ball.commentaryUpdated && (
                        <span
                          className="ml-1.5 inline-block rounded bg-emerald-100 px-1 py-0.5 align-middle text-[9px] font-bold tracking-wide text-emerald-700 uppercase"
                          title="Updated live commentary"
                        >
                          AI
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
