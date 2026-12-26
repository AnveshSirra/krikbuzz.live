export function TopBar() {
  return (
    <header className="relative flex h-14 shrink-0 items-center justify-center overflow-hidden bg-pitch-950 text-white shadow-sm">
      <svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        className="pointer-events-none absolute -right-4 -top-6 h-32 w-32 opacity-[0.13]"
      >
        <circle cx="60" cy="60" r="52" fill="#e11d48" />
        <path
          d="M36 12 C56 34 56 86 36 108 M84 12 C64 34 64 86 84 108"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeDasharray="5 4"
        />
      </svg>
      <span className="relative text-xl font-extrabold tracking-tight">Krikbuzz</span>
    </header>
  );
}
