import { useEffect, useState, type FormEvent } from "react";
import { getUserFacingError, requestJson } from "../lib/api";

interface PredictionsPanelProps {
  apiBaseUrl: string;
  matchId: string;
  token: string | null;
}

interface MatchDetails {
  status: string;
  currentInnings: number;
  oversLimit: number;
}

interface DeliveryPosition {
  innings: number;
  over_number: number;
}

interface PredictionTarget {
  innings: number;
  over: number;
}

const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"] as const;
type PredictionBucket = typeof PREDICTION_BUCKETS[number];

function isPredictionBucket(value: string): value is PredictionBucket {
  return PREDICTION_BUCKETS.includes(value as PredictionBucket);
}

export function PredictionsPanel({
  apiBaseUrl,
  matchId,
  token,
}: PredictionsPanelProps) {
  const [target, setTarget] = useState<PredictionTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [bucket, setBucket] = useState<PredictionBucket>("0-5");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void Promise.all([
      requestJson<{ match: MatchDetails }>(
        apiBaseUrl,
        `/api/matches/${encodeURIComponent(matchId)}`,
        { signal: controller.signal },
      ),
      requestJson<{ deliveries: DeliveryPosition[] }>(
        apiBaseUrl,
        `/api/matches/${encodeURIComponent(matchId)}/deliveries`,
        { signal: controller.signal },
      ),
    ]).then(([matchResult, deliveryResult]) => {
      const match = matchResult.match;
      const currentDeliveries = deliveryResult.deliveries.filter(
        (delivery) => delivery.innings === match.currentInnings,
      );
      const highestStartedOver = currentDeliveries.reduce(
        (highest, delivery) => Math.max(highest, delivery.over_number),
        0,
      );
      const nextInnings =
        match.status === "completed" ||
        match.status === "abandoned" ||
        highestStartedOver >= match.oversLimit;
      setTarget({
        innings: nextInnings ? match.currentInnings + 1 : match.currentInnings,
        over: nextInnings ? 1 : highestStartedOver + 1,
      });
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) {
        setError(getUserFacingError(requestError));
      }
    }).finally(() => {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    });

    return () => controller.abort();
  }, [apiBaseUrl, matchId, refreshKey]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || !token) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await requestJson<{ prediction: PredictionTarget & { bucket: PredictionBucket } }>(
        apiBaseUrl,
        `/api/matches/${encodeURIComponent(matchId)}/predictions`,
        {
          method: "POST",
          token,
          body: { innings: target.innings, over: target.over, bucket },
        },
      );
      setSubmitted(true);
      setNotice(`Prediction saved for innings ${target.innings}, over ${target.over}.`);
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-5">
        <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">Over predictor</p>
        <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
          Predict the next over
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          Choose the total-runs bucket for the next unstarted over. Exact picks score 10 points.
        </p>
      </div>

      {loading ? (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          Checking the next eligible over...
        </p>
      ) : error && !target ? (
        <div className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          <p role="alert">{error}</p>
          <button
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
            className="min-h-11 rounded-lg border border-rose-300 px-3 font-semibold hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-700"
          >
            Try again
          </button>
        </div>
      ) : target ? (
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className="rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-100">
            <p className="text-xs font-semibold text-emerald-900">Your prediction is for</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-emerald-950">
              Innings {target.innings} · Over {target.over}
            </p>
          </div>

          <label className="block text-sm font-semibold text-slate-800" htmlFor="prediction-bucket">
            Total runs in the over
            <select
              id="prediction-bucket"
              value={bucket}
              onChange={(event) => {
                if (isPredictionBucket(event.target.value)) {
                  setBucket(event.target.value);
                }
              }}
              className="mt-1.5 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              {PREDICTION_BUCKETS.map((option) => (
                <option key={option} value={option}>
                  {option} runs
                </option>
              ))}
            </select>
          </label>

          {!token && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">
              Sign in above to submit a prediction.
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
              {notice}
            </p>
          )}

          <button
            type="submit"
          disabled={!token || pending || submitted}
            className="min-h-12 w-full rounded-xl bg-pitch-800 px-4 text-base font-bold text-white transition hover:bg-pitch-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:w-auto sm:min-w-48"
          >
          {pending ? "Submitting..." : submitted ? "Prediction submitted" : "Submit prediction"}
          </button>
        </form>
      ) : (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          The next over is not available yet.
        </p>
      )}
    </section>
  );
}
