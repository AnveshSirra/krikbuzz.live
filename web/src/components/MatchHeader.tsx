import { getBallChipMeta } from "../lib/streamParser";
import type { BallDelivery, ConnectionStatus, Scorecard } from "../types/match";

interface MatchHeaderProps {
  title: string;
  teamA: string;
  teamB: string;
  scorecard: Scorecard | null;
  latestBall: BallDelivery | null;
  recentBalls: BallDelivery[];
  status: ConnectionStatus;
  onReconnect: () => void;
}

function TeamCrest({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#e8f5f1] text-xs font-extrabold text-[#00795e] ring-1 ring-[#b7ded2]">
      {initials || "?"}
    </span>
  );
}

const BALL_TONE: Record<string, string> = {
  dot: "bg-[#f5f7fa] text-slate-700",
  run: "bg-[#e8f5f1] text-[#00795e]",
  four: "bg-[#009270] text-white",
  six: "bg-[#00795e] text-white",
  extra: "bg-amber-50 text-amber-800",
  wicket: "bg-[#e63946] text-white",
};

export function MatchHeader({
  title,
  teamA,
  teamB,
  scorecard,
  latestBall,
  recentBalls,
  status,
  onReconnect,
}: MatchHeaderProps) {
  const score = scorecard ? `${scorecard.runs}/${scorecard.wickets}` : "--/--";
  const overs = scorecard?.overs;
  const runRate = scorecard?.runRate;

  return (
    <section className="relative isolate overflow-hidden rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
      <svg aria-hidden="true" viewBox="0 0 360 150" className="pointer-events-none absolute right-0 top-0 -z-10 h-full w-2/3 text-[#009270] opacity-[0.08]" fill="none">
        <path d="M130 160c39-72 100-110 184-112 18 0 33 2 50 8M146 160c40-62 96-94 171-94 18 0 34 3 49 8" stroke="currentColor" />
        <circle cx="292" cy="45" r="43" stroke="currentColor" />
        <path d="M280 13c15 18 15 45 0 63m25-63c-15 18-15 45 0 63" stroke="currentColor" strokeDasharray="3 4" />
      </svg>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          {title || "Demo match"}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${status === "live" ? "bg-[#009270]" : status === "connecting" ? "animate-pulse bg-amber-500" : "bg-slate-400"}`} />
          <span className="text-[11px] font-semibold text-slate-600">
            {status === "live" ? "Live" : status === "connecting" ? "Connecting" : status === "reconnecting" ? "Reconnecting" : "Offline"}
          </span>
          {status === "closed" && (
            <button type="button" onClick={onReconnect} className="min-h-8 rounded-lg px-2 text-[11px] font-semibold text-[#00795e] underline">
              Retry
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {teamA && <TeamCrest name={teamA} />}
          <span className="truncate text-sm font-bold text-slate-900">{teamA}</span>
        </div>
        <span className="text-[10px] font-semibold text-slate-400">VS</span>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <span className="truncate text-right text-sm font-bold text-slate-900">{teamB}</span>
          {teamB && <TeamCrest name={teamB} />}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-t border-slate-100 pt-3">
        <div className="flex items-baseline gap-2">
          <span className="text-[32px] leading-none font-extrabold tracking-tight tabular-nums text-slate-950">{score}</span>
          {overs && <span className="text-sm font-medium tabular-nums text-slate-500">{overs} ov</span>}
          {typeof runRate === "number" && Number.isFinite(runRate) && (
            <span className="text-xs tabular-nums text-slate-500">RR {runRate.toFixed(2)}</span>
          )}
          {latestBall && <span className="text-[10px] text-slate-400">Inn {latestBall.innings}</span>}
        </div>
        {recentBalls.length > 0 && (
          <div className="flex items-center gap-1.5" aria-label="Last six balls">
            {recentBalls.map((ball) => {
              const { label, tone, title: ballTitle } = getBallChipMeta(ball);
              return (
                <span key={ball.key} title={ballTitle} className={`grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[10px] font-bold tabular-nums ${BALL_TONE[tone]}`}>
                  {label}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
