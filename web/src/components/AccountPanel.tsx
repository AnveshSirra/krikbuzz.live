import { useState, type FormEvent } from "react";
import {
  getUserFacingError,
  requestJson,
  type AuthSession,
} from "../lib/api";

interface AccountPanelProps {
  apiBaseUrl: string;
  session: AuthSession | null;
  onSignIn: (session: AuthSession) => void;
  onSignOut: () => void;
}

interface AuthResponse {
  token: string;
  user: AuthSession["user"];
}

export function AccountPanel({
  apiBaseUrl,
  session,
  onSignIn,
  onSignOut,
}: AccountPanelProps) {
  const [open, setOpen] = useState(false);
  const [isSignup, setIsSignup] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleOpen() {
    setError(null);
    setOpen((value) => !value);
  }

  function switchMode() {
    setIsSignup((value) => !value);
    setError(null);
    setPassword("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || password.length === 0) {
      setError("Enter your email and password.");
      return;
    }
    if (isSignup && name.trim().length === 0) {
      setError("Enter your name.");
      return;
    }

    setPending(true);
    setError(null);
    try {
      const response = await requestJson<AuthResponse>(
        apiBaseUrl,
        isSignup ? "/api/auth/signup" : "/api/auth/login",
        {
          method: "POST",
          body: {
            ...(isSignup ? { name: name.trim() } : {}),
            email: trimmedEmail,
            password,
          },
        },
      );
      onSignIn({ token: response.token, user: response.user });
      setPassword("");
      setName("");
      setOpen(false);
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="relative shrink-0">
      {session ? (
        <div className="flex items-center gap-2">
          <span className="hidden max-w-32 truncate text-sm font-semibold text-slate-700 sm:block">
            {session.user.name}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            Sign out
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="account-panel"
            onClick={toggleOpen}
            className="min-h-10 rounded-xl bg-[#009270] px-3.5 text-sm font-bold text-white transition hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            Sign Up / Log In
          </button>
          {open && (
            <section
              id="account-panel"
              role="dialog"
              aria-modal="true"
              aria-label={isSignup ? "Create an account" : "Log in"}
              className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">
                  {isSignup ? "Create your account" : "Welcome back"}
                </h2>
                <button
                  type="button"
                  onClick={toggleOpen}
                  aria-label="Close account panel"
                  className="min-h-11 min-w-11 rounded-lg text-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
                >
                  ×
                </button>
              </div>
              <form className="space-y-3" onSubmit={(event) => void submit(event)}>
                {isSignup && (
                  <label className="block text-sm font-semibold text-slate-700">
                    Name
                    <input
                      autoComplete="name"
                      required
                      maxLength={120}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 font-normal focus-visible:outline-2 focus-visible:outline-emerald-700"
                    />
                  </label>
                )}
                <label className="block text-sm font-semibold text-slate-700">
                  Email
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 font-normal focus-visible:outline-2 focus-visible:outline-emerald-700"
                  />
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Password
                  <input
                    type="password"
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    required
                    minLength={isSignup ? 8 : undefined}
                    maxLength={72}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 font-normal focus-visible:outline-2 focus-visible:outline-emerald-700"
                  />
                </label>
                {error && (
                  <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-sm text-rose-800">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={pending}
                  className="min-h-11 w-full rounded-xl bg-pitch-800 px-4 text-sm font-bold text-white transition hover:bg-pitch-700 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  {pending ? "Please wait..." : isSignup ? "Create account" : "Log in"}
                </button>
              </form>
              <button
                type="button"
                onClick={switchMode}
                className="mt-3 min-h-11 w-full text-sm font-semibold text-emerald-800 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-emerald-700"
              >
                {isSignup ? "Already have an account? Log in" : "New here? Create an account"}
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
