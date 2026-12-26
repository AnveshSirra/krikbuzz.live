import { IPL_2025_FINAL_METADATA } from "../data/ipl2025Final";
import type { SectionId } from "./NavigationBars";

interface CompletedMatchesViewProps {
  onOpenMatch: (section: SectionId) => void;
}

export function CompletedMatchesView({ onOpenMatch }: CompletedMatchesViewProps) {
  const match = IPL_2025_FINAL_METADATA;

  return (
    <div className="space-y-3.5">
      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200/80">
        <h2 className="text-sm font-bold text-slate-900">Completed Matches</h2>
        <p className="mt-1 text-xs text-slate-500">
          Full ball-by-ball replays, scorecards, and analytics for finished fixtures.
        </p>
      </section>

      <button
        type="button"
        onClick={() => onOpenMatch("final")}
        className="w-full rounded-2xl bg-pitch-900 p-4 text-left text-white shadow-xs transition hover:bg-pitch-800"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-rose-200 uppercase">
            Completed
          </span>
          <span className="text-[11px] text-emerald-100/80">
            {match.date.slice(0, 10)} · {match.venue}, {match.city}
          </span>
        </div>
        <h3 className="mt-2 text-base font-extrabold">{match.title}</h3>
        <p className="mt-1 text-sm font-semibold text-emerald-200">{match.result.summary}</p>
        <p className="mt-2 text-xs text-emerald-100/80">
          RCB 190/9 (20) · PBKS 184/7 (20) · Player of the Match: {match.playerOfTheMatch}
        </p>
        <span className="mt-3 inline-flex min-h-9 items-center rounded-xl bg-white px-3 text-xs font-bold text-pitch-900">
          Open replay →
        </span>
      </button>
    </div>
  );
}
