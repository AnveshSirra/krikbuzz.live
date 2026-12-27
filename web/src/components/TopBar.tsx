import type { ReactNode } from "react";

interface TopBarProps {
  accountPanel: ReactNode;
}

export function TopBar({ accountPanel }: TopBarProps) {
  return (
    <header className="relative isolate flex h-14 shrink-0 items-center justify-between overflow-hidden border-b border-slate-200 bg-white px-3 sm:px-5">
      <svg
        aria-hidden="true"
        viewBox="0 0 420 64"
        className="pointer-events-none absolute inset-0 h-full w-full text-[#009270]"
        fill="none"
      >
        <path d="M245 68c32-29 73-43 122-41 22 1 39 6 59 17M230 78c41-27 86-38 140-31 20 3 39 9 58 20" stroke="currentColor" strokeWidth="1" opacity=".11" />
        <circle cx="347" cy="17" r="43" stroke="currentColor" opacity=".1" />
        <path d="M335-13c15 18 15 45 0 63m25-63c-15 18-15 45 0 63" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4" opacity=".13" />
      </svg>
      <a href="/" aria-label="Krikbuzz Live home" className="relative z-10 flex items-center gap-2.5">
        <svg aria-hidden="true" viewBox="0 0 36 36" className="h-8 w-8">
          <circle cx="18" cy="18" r="17" fill="#009270" />
          <path d="M11 8c7 5 7 15 0 20M16 7c7 6 7 16 0 22" stroke="white" strokeWidth="2" strokeLinecap="round" fill="none" />
          <circle cx="24" cy="18" r="2.3" fill="#E63946" />
        </svg>
        <span className="text-lg font-extrabold tracking-tight text-slate-950">
          Krikbuzz<span className="text-[#009270]"> Live</span>
        </span>
      </a>
      <div className="relative z-10">{accountPanel}</div>
    </header>
  );
}
