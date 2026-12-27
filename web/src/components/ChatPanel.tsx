import { useEffect, useState, type FormEvent } from "react";
import {
  getUserFacingError,
  requestJson,
} from "../lib/api";
import type { ChatMessage, ConnectionStatus } from "../types/match";

interface ChatPanelProps {
  apiBaseUrl: string;
  matchId: string;
  token: string | null;
  liveMessages: ChatMessage[];
  deletedMessageIds: string[];
  connectionStatus: ConnectionStatus;
}

function mergeMessages(
  current: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    byId.set(message.id, message);
  }
  return [...byId.values()]
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .slice(-100);
}

export function ChatPanel({
  apiBaseUrl,
  matchId,
  token,
  liveMessages,
  deletedMessageIds,
  connectionStatus,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    setLoading(true);
    setError(null);
    void requestJson<{ messages: ChatMessage[] }>(
      apiBaseUrl,
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=100`,
      { signal: controller.signal },
    ).then((result) => {
      if (active) {
        setMessages((current) => mergeMessages(current, result.messages));
      }
    }).catch((requestError: unknown) => {
      if (active && !controller.signal.aborted) {
        setError(getUserFacingError(requestError));
      }
    }).finally(() => {
      if (active && !controller.signal.aborted) {
        setLoading(false);
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [apiBaseUrl, matchId]);

  useEffect(() => {
    if (liveMessages.length > 0) {
      setMessages((current) => mergeMessages(current, liveMessages));
    }
  }, [liveMessages]);

  useEffect(() => {
    if (deletedMessageIds.length > 0) {
      const deleted = new Set(deletedMessageIds);
      setMessages((current) => current.filter((message) => !deleted.has(message.id)));
    }
  }, [deletedMessageIds]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!token || !text || pending) return;

    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await requestJson<{ message: ChatMessage }>(
        apiBaseUrl,
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        { method: "POST", token, body: { text } },
      );
      setMessages((current) => mergeMessages(current, [result.message]));
      setDraft("");
      setNotice("Message sent.");
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-bold tracking-wide text-emerald-800 uppercase">Fan zone</p>
          <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            Match chat
          </h1>
        </div>
        <span
          role="status"
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
            connectionStatus === "live"
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-900"
          }`}
        >
          {connectionStatus === "live" ? "Live updates on" : connectionStatus === "reconnecting" ? "Reconnecting..." : connectionStatus === "connecting" ? "Connecting..." : "Offline"}
        </span>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
          {notice}
        </p>
      )}

      <div
        className="mb-4 max-h-[55dvh] min-h-40 space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-3 sm:p-4"
        role="log"
        aria-label="Match chat messages"
        aria-live="polite"
        aria-relevant="additions text"
        aria-atomic="false"
      >
        {loading ? (
          <p role="status" className="py-8 text-center text-sm text-slate-500">
            Loading chat...
          </p>
        ) : error && messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Chat history could not be loaded.
          </p>
        ) : messages.length === 0 ? (
          <p role="status" className="py-8 text-center text-sm text-slate-500">
            No messages yet. Start the conversation.
          </p>
        ) : (
          messages.map((message) => (
            <article key={message.id} className="rounded-xl bg-white p-3 shadow-xs ring-1 ring-slate-200/70">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <h2 className="max-w-[70%] truncate text-sm font-bold text-slate-900">
                  {message.userName}
                </h2>
                <time
                  dateTime={message.createdAt}
                  className="text-xs text-slate-500"
                >
                  {new Date(message.createdAt).toLocaleTimeString([], {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
              </div>
              <p className="mt-1 break-words text-sm leading-relaxed text-slate-700">
                {message.body}
              </p>
            </article>
          ))
        )}
      </div>

      {token ? (
        <form className="space-y-2" onSubmit={(event) => void submit(event)}>
          <label htmlFor="chat-message" className="block text-sm font-semibold text-slate-800">
            Your message
          </label>
          <textarea
            id="chat-message"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            maxLength={300}
            rows={3}
            placeholder="Keep it friendly and cricket-focused..."
            className="w-full resize-y rounded-xl border border-slate-300 p-3 text-base leading-relaxed focus-visible:outline-2 focus-visible:outline-emerald-700"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-slate-500" aria-live="polite">
              {Array.from(draft).length}/300
            </span>
            <button
              type="submit"
              disabled={pending || draft.trim().length === 0}
              className="min-h-12 min-w-32 rounded-xl bg-pitch-800 px-5 text-sm font-bold text-white transition hover:bg-pitch-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              {pending ? "Sending..." : "Send message"}
            </button>
          </div>
        </form>
      ) : (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Sign in above to join the conversation.
        </p>
      )}
    </section>
  );
}
