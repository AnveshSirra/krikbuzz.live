import { CommentaryFeed } from "./CommentaryFeed";
import { ReplayControls } from "./ReplayControls";
import { IPL_2025_FINAL_METADATA } from "../data/ipl2025Final";
import { toBallDeliveries } from "../data/liveMatch";
import type { ReplaySpeed } from "../hooks/useMatchReplay";
import type { CanonicalDelivery, MatchSnapshot } from "../types/cricket";

interface CompletedFinalViewProps {
  snapshot: MatchSnapshot;
  deliveries: CanonicalDelivery[];
  position: number;
  total: number;
  playing: boolean;
  speed: ReplaySpeed;
  onToggle: () => void;
  onReset: () => void;
  onFinish: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onSeek: (position: number) => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
}

export function CompletedFinalView({
  snapshot,
  deliveries,
  position,
  total,
  playing,
  speed,
  onToggle,
  onReset,
  onFinish,
  onStepBack,
  onStepForward,
  onSeek,
  onSpeedChange,
}: CompletedFinalViewProps) {
  const visible = deliveries.slice(0, position);
  const ballDeliveries = toBallDeliveries(visible);

  return (
    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[320px_1fr] lg:items-start lg:gap-5">
      <div className="space-y-3 lg:sticky lg:top-4">
        <section className="rounded-2xl bg-pitch-900 p-4 text-white shadow-xs">
          <p className="text-[10px] font-bold tracking-wide text-emerald-300 uppercase">
            Completed · {IPL_2025_FINAL_METADATA.date.slice(0, 10)}
          </p>
          <h2 className="mt-1 text-base font-extrabold">{IPL_2025_FINAL_METADATA.title}</h2>
          <p className="mt-0.5 text-[11px] text-emerald-100/80">
            {IPL_2025_FINAL_METADATA.venue}, {IPL_2025_FINAL_METADATA.city}
          </p>
          <p className="mt-2 text-sm font-bold text-emerald-200">
            {IPL_2025_FINAL_METADATA.result.summary}
          </p>
          <div className="mt-3 space-y-1.5 tabular-nums">
            {snapshot.innings.map((innings) => (
              <div key={innings.innings} className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-100/90">
                  {innings.battingTeamId.toUpperCase()}
                </span>
                <span className="font-extrabold">
                  {innings.runs}/{innings.wickets}
                  <span className="ml-1 font-medium text-emerald-100/70">
                    ({innings.overs} ov)
                  </span>
                </span>
              </div>
            ))}
          </div>
          {snapshot.target !== null && (
            <p className="mt-2 text-[11px] text-emerald-100/80">Target {snapshot.target}</p>
          )}
        </section>

        <ReplayControls
          position={position}
          total={total}
          playing={playing}
          speed={speed}
          onToggle={onToggle}
          onReset={onReset}
          onFinish={onFinish}
          onStepBack={onStepBack}
          onStepForward={onStepForward}
          onSeek={onSeek}
          onSpeedChange={onSpeedChange}
        />
      </div>

      <CommentaryFeed
        deliveries={ballDeliveries}
        status="live"
        paused={false}
        matchId={IPL_2025_FINAL_METADATA.id}
      />
    </div>
  );
}
