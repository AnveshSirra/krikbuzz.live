import {
  formatDeliveryOverBall,
  getBallChipMeta,
  type BallChipTone,
} from "../lib/streamParser";
import type { BallDelivery } from "../types/match";

interface CurrentOverStripProps {
  innings: number;
  overNumber: number;
  balls: BallDelivery[];
}

const CHIP_STYLES: Record<BallChipTone, string> = {
  dot: "bg-slate-200/80 text-slate-600 ring-slate-300/70",
  run: "bg-white text-slate-900 ring-slate-300",
  four: "bg-sky-600 text-white ring-sky-700/60 shadow-xs",
  six: "bg-emerald-600 text-white ring-emerald-700/60 shadow-xs",
  extra: "bg-amber-50 text-amber-800 ring-amber-300",
  wicket: "bg-rose-600 text-white ring-rose-700/60 shadow-xs",
};

export function CurrentOverStrip({
  innings,
  overNumber,
  balls,
}: CurrentOverStripProps) {
  const overRuns = balls.reduce(
    (sum, ball) => sum + ball.runs_off_bat + ball.extras,
    0,
  );
  const overWickets = balls.filter((ball) => ball.wicket_type !== null).length;

  return (
    <section
      aria-label={`Innings ${innings}, Over ${overNumber} deliveries`}
      aria-live="polite"
      aria-relevant="additions text"
      aria-atomic="false"
      className="rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-200/80"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="truncate text-xs font-bold tracking-wide text-slate-700 uppercase">
            Over {overNumber}
          </h2>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
            Inn {innings}
          </span>
          {balls.length > 6 && (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200 tabular-nums">
              {balls.length} balls
            </span>
          )}
        </div>
        <div className="shrink-0 text-xs font-semibold text-slate-600 tabular-nums">
          {overRuns} run{overRuns === 1 ? "" : "s"}
          {overWickets > 0 ? (
            <span className="ml-1.5 text-rose-600">
              · {overWickets} wkt{overWickets === 1 ? "" : "s"}
            </span>
          ) : null}
        </div>
      </div>

      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
        {balls.map((ball, index) => {
          const meta = getBallChipMeta(ball);
          const isLatest = index === balls.length - 1;
          return (
            <div
              key={ball.key}
              className="flex shrink-0 flex-col items-center gap-1"
              title={`${formatDeliveryOverBall(ball)} — ${meta.title}`}
            >
              <span
                className={`inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-xs font-bold tabular-nums ring-1 transition ${
                  CHIP_STYLES[meta.tone]
                } ${isLatest ? "ring-2 ring-offset-2 ring-offset-white" : ""}`}
              >
                {meta.label}
              </span>
              <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                {formatDeliveryOverBall(ball)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
