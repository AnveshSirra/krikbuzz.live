import { REPLAY_SPEEDS, type ReplaySpeed } from "../hooks/useMatchReplay";

interface ReplayControlsProps {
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

export function ReplayControls({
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
}: ReplayControlsProps) {
  return (
    <section className="rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-200/80">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          className="min-h-10 rounded-xl bg-pitch-800 px-4 text-xs font-bold text-white transition hover:bg-pitch-700"
        >
          {playing ? "Pause" : position >= total ? "Replay" : "Play"}
        </button>
        <button
          type="button"
          onClick={onStepBack}
          className="min-h-10 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200"
        >
          −1 ball
        </button>
        <button
          type="button"
          onClick={onStepForward}
          className="min-h-10 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200"
        >
          +1 ball
        </button>
        <button
          type="button"
          onClick={onReset}
          className="min-h-10 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={onFinish}
          className="min-h-10 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200"
        >
          End
        </button>
        <div className="ml-auto flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          {REPLAY_SPEEDS.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={speed === value}
              onClick={() => onSpeedChange(value)}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums ${
                speed === value ? "bg-pitch-800 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {value}×
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3">
        <label className="sr-only" htmlFor="replay-position">
          Replay delivery position
        </label>
        <input
          id="replay-position"
          type="range"
          min={0}
          max={total}
          value={position}
          onChange={(event) => onSeek(Number(event.target.value))}
          className="w-full accent-pitch-700"
        />
        <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
          <span>Delivery {position} of {total}</span>
          <span>{Math.round((position / Math.max(1, total)) * 100)}%</span>
        </div>
      </div>
    </section>
  );
}
