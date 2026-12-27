export type SectionId =
  | "match"
  | "predict"
  | "chat"
  | "ask"
  | "leaderboard"
  | "completed"
  | "final"
  | "scorecard"
  | "analytics"
  | "summary"
  | "standings";

const OPTIONS: readonly { id: SectionId; label: string; icon: string }[] = [
  { id: "match", label: "Match", icon: "●" },
  { id: "predict", label: "Predict", icon: "↗" },
  { id: "chat", label: "Chat", icon: "☰" },
  { id: "ask", label: "Ask", icon: "?" },
  { id: "leaderboard", label: "Leaderboard", icon: "⌁" },
];

export function BottomBar({
  section,
  onSelect,
}: {
  section: SectionId;
  onSelect: (section: SectionId) => void;
}) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-1 pb-[max(.35rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur lg:mx-auto lg:max-w-3xl lg:rounded-t-2xl lg:border-x"
    >
      <div className="mx-auto grid max-w-xl grid-cols-5">
        {OPTIONS.map((option) => {
          const active = section === option.id;
          return (
            <button
              type="button"
              key={option.id}
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(option.id)}
              className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#009270] ${
                active ? "text-[#00795e]" : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <span className="text-base leading-4" aria-hidden="true">{option.icon}</span>
              <span className="max-w-full truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
