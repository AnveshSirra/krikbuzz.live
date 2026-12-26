import type { ReactNode } from "react";

interface TopBarProps {
  accountPanel: ReactNode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export function TopBar({ accountPanel, sidebarOpen, onToggleSidebar }: TopBarProps) {
  return (
    <header className="relative z-50 flex h-14 shrink-0 items-center justify-between overflow-visible border-b border-white/10 bg-pitch-950 px-3 text-white shadow-sm sm:px-5">
      <svg
        aria-hidden="true"
        viewBox="0 0 300 56"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.13]"
      >
        <circle cx="245" cy="8" r="35" fill="#e2bb70" />
        <circle cx="280" cy="45" r="23" fill="#e2bb70" />
        <path
          d="M228 -18 C244 2 244 34 228 54 M260 -18 C244 2 244 34 260 54"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
      </svg>
      <div className="relative z-10 flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "Collapse navigation" : "Open navigation"}
          aria-expanded={sidebarOpen}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/85 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <a href="/" className="truncate font-display text-2xl font-bold leading-none tracking-wide text-white">
          Krikbuzz<span className="text-emerald-300">.</span>
        </a>
        <span className="hidden border-l border-white/15 pl-3 text-[10px] font-semibold tracking-[0.18em] text-white/50 uppercase sm:block">
          Match centre
        </span>
      </div>
      <div className="relative z-10">{accountPanel}</div>
    </header>
  );
}
