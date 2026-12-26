import { useState, type FormEvent } from "react";
import { getUserFacingError, requestJson } from "../lib/api";

interface AskMatchPanelProps {
  apiBaseUrl: string;
  matchId: string;
}

const EXAMPLE_QUESTIONS = [
  "What is the current score?",
  "Who is the top scorer?",
  "Who is the top bowler?",
  "What happened on the last ball?",
];

export function AskMatchPanel({ apiBaseUrl, matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || pending) return;

    setPending(true);
    setError(null);
    setAnswer(null);
    try {
      const result = await requestJson<{ answer: string }>(
        apiBaseUrl,
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        { method: "POST", body: { question: trimmed } },
      );
      setAnswer(result.answer);
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4">
        <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">Match assistant</p>
        <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
          Ask the match
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          Answers use recorded scorecards, batting and bowling figures, and recent deliveries.
          Questions about facts not stored for this match are refused.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap gap-2" aria-label="Example questions">
        {EXAMPLE_QUESTIONS.map((example) => (
          <button
            type="button"
            key={example}
            onClick={() => setQuestion(example)}
            className="min-h-11 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            {example}
          </button>
        ))}
      </div>

      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <label htmlFor="match-question" className="block text-sm font-semibold text-slate-800">
          Your question
        </label>
        <textarea
          id="match-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={300}
          rows={3}
          placeholder="For example, what is the current run rate?"
          className="w-full resize-y rounded-xl border border-slate-300 p-3 text-base leading-relaxed focus-visible:outline-2 focus-visible:outline-emerald-700"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs tabular-nums text-slate-500" aria-live="polite">
            {Array.from(question).length}/300
          </span>
          <button
            type="submit"
            disabled={pending || question.trim().length === 0}
            className="min-h-12 min-w-36 rounded-xl bg-pitch-800 px-5 text-sm font-bold text-white transition hover:bg-pitch-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            {pending ? "Checking match data..." : "Ask"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      {answer && (
        <div
          role="region"
          aria-label="Match answer"
          aria-live="polite"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-950"
        >
          <h2 className="mb-1 font-bold">Answer</h2>
          <p>{answer}</p>
        </div>
      )}
    </section>
  );
}
