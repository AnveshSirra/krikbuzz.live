import type { ReactNode } from "react";

export type SectionId =
  | "live"
  | "completed"
  | "final"
  | "scorecard"
  | "analytics"
  | "chat"
  | "ask";

export type MatchMode = "live" | "completed";

export interface NavOption {
  id: SectionId;
  label: string;
}

export const MATCH_OPTIONS: readonly NavOption[] = [
  { id: "live", label: "Live Match" },
  { id: "completed", label: "Completed Matches" },
  { id: "final", label: "IPL 2025 Final (RCB vs PBKS)" },
];

export const VIEW_OPTIONS: readonly NavOption[] = [
  { id: "scorecard", label: "Scorecard" },
  { id: "analytics", label: "Analytics" },
  { id: "chat", label: "Chat & Predictions" },
  { id: "ask", label: "Ask" },
];

export const NAV_OPTIONS: readonly NavOption[] = [...MATCH_OPTIONS, ...VIEW_OPTIONS];

interface NavigationBarsProps {
  section: SectionId;
  matchMode: MatchMode;
  onSelect: (option: SectionId) => void;
  accountPanel?: ReactNode;
}

function buttonClass(active: boolean): string {
  return `min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700 ${
    active
      ? "bg-pitch-800 text-white shadow-xs"
      : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
  }`;
}

export function SideBar({ section, matchMode, onSelect, accountPanel }: NavigationBarsProps) {
  const activeMatch =
    section === "live"
      ? "live"
      : section === "completed"
        ? "completed"
        : section === "final"
          ? "final"
          : matchMode === "live"
            ? "live"
            : "final";

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
      <nav aria-label="Primary navigation" className="flex-1 space-y-1 p-3">
        {NAV_OPTIONS.map((option) => {
          const active =
            section === option.id ||
            (MATCH_OPTIONS.some((match) => match.id === option.id) &&
              activeMatch === option.id);
          return (
            <button
              type="button"
              key={option.id}
              aria-current={section === option.id ? "page" : undefined}
              aria-pressed={MATCH_OPTIONS.some((match) => match.id === option.id) ? active : undefined}
              onClick={() => onSelect(option.id)}
              className={`w-full rounded-xl px-3 text-left ${buttonClass(active)}`}
            >
              {option.label}
            </button>
          );
        })}
      </nav>
      {accountPanel && <div className="border-t border-slate-200 p-3">{accountPanel}</div>}
    </aside>
  );
}

export function BottomBar({ section, matchMode, onSelect }: NavigationBarsProps) {
  const activeMatch =
    section === "live"
      ? "live"
      : section === "completed"
        ? "completed"
        : section === "final"
          ? "final"
          : matchMode === "live"
            ? "live"
            : "final";

  return (
    <nav
      aria-label="Match and view navigation"
      className="sticky bottom-0 z-40 shrink-0 border-t border-slate-200 bg-white px-2 py-1.5 lg:hidden"
    >
      <div className="no-scrollbar flex gap-1 overflow-x-auto">
        {MATCH_OPTIONS.map((option) => (
          <button
            type="button"
            key={option.id}
            aria-current={section === option.id ? "page" : undefined}
            aria-pressed={activeMatch === option.id}
            onClick={() => onSelect(option.id)}
            className={buttonClass(activeMatch === option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="no-scrollbar mt-1 flex gap-1 overflow-x-auto">
        {VIEW_OPTIONS.map((option) => (
          <button
            type="button"
            key={option.id}
            aria-current={section === option.id ? "page" : undefined}
            onClick={() => onSelect(option.id)}
            className={buttonClass(section === option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
