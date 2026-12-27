import { useCallback, useEffect, useRef, useState } from "react";
import { buildStreamUrl } from "../lib/streamConfig";
import {
  applyCommentaryPatch,
  mergeDelivery,
  parseStreamFrame,
} from "../lib/streamParser";
import type {
  BallDelivery,
  ChatMessage,
  ConnectionStatus,
  Scorecard,
  StreamConfig,
} from "../types/match";

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 15_000;

const NO_DELIVERIES: readonly BallDelivery[] = [];

function buildBatchReplayUrl(config: StreamConfig, since: number): string {
  const url = new URL(buildStreamUrl(config, since));
  url.searchParams.set("batchReplay", "1");
  return url.toString();
}

export interface MatchStreamState {
  status: ConnectionStatus;
  paused: boolean;
  deliveries: BallDelivery[];
  chatMessages: ChatMessage[];
  deletedChatMessageIds: string[];
  leaderboardRevision: number;
  scorecard: Scorecard | null;
  lastSeq: number;
  receivedCount: number;
  ignoredMalformedCount: number;
  reconnectAttempt: number;
  activeUrl: string;
  liveDelivery: BallDelivery | null;
  pause: () => void;
  resume: () => void;
  reconnect: () => void;
}

export function useMatchStream(
  config: StreamConfig,
  enabled = true,
  initialDeliveries: readonly BallDelivery[] = NO_DELIVERIES,
): MatchStreamState {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [paused, setPaused] = useState(false);
  const [deliveries, setDeliveries] = useState<BallDelivery[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [deletedChatMessageIds, setDeletedChatMessageIds] = useState<string[]>([]);
  const [leaderboardRevision, setLeaderboardRevision] = useState(0);
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [lastSeq, setLastSeq] = useState(config.initialSince);
  const [receivedCount, setReceivedCount] = useState(0);
  const [ignoredMalformedCount, setIgnoredMalformedCount] = useState(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [activeUrl, setActiveUrl] = useState(() => buildBatchReplayUrl(config, config.initialSince));

  const socketRef = useRef<WebSocket | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const lastSeqRef = useRef(config.initialSince);
  const seenKeysRef = useRef<Set<string>>(new Set());
  const attemptRef = useRef(0);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const configRef = useRef(config);
  const replayingRef = useRef(true);
  const replayDeliveriesRef = useRef<BallDelivery[]>([]);
  const replayScorecardRef = useRef<Scorecard | null>(null);
  const replayCountRef = useRef(0);
  const [liveDelivery, setLiveDelivery] = useState<BallDelivery | null>(null);
  configRef.current = config;

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const closeCurrentSocket = useCallback(() => {
    const existing = socketRef.current;
    socketRef.current = null;
    if (existing) {
      existing.onopen = null;
      existing.onmessage = null;
      existing.onerror = null;
      existing.onclose = null;
      if (
        existing.readyState === WebSocket.OPEN ||
        existing.readyState === WebSocket.CONNECTING
      ) {
        existing.close(1000, "Client reset");
      }
    }
  }, []);

  const connect = useCallback(
    (isRetry: boolean) => {
      if (!mountedRef.current || pausedRef.current) {
        return;
      }

      clearRetryTimer();
      closeCurrentSocket();

      const generation = ++generationRef.current;
      replayingRef.current = true;
      const url = buildBatchReplayUrl(configRef.current, lastSeqRef.current);
      setActiveUrl(url);
      setStatus(isRetry ? "reconnecting" : "connecting");

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        if (mountedRef.current && generation === generationRef.current && !pausedRef.current) {
          setStatus("closed");
        }
        return;
      }

      socketRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current || generation !== generationRef.current) {
          ws.close(1000, "Stale socket");
          return;
        }
        attemptRef.current = 0;
        setReconnectAttempt(0);
        setStatus("live");
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current || generation !== generationRef.current) {
          return;
        }
        if (typeof event.data !== "string") {
          setIgnoredMalformedCount((count) => count + 1);
          return;
        }

        const parsed = parseStreamFrame(event.data, configRef.current.matchId);
        if (!parsed) {
          setIgnoredMalformedCount((count) => count + 1);
          return;
        }

        if (parsed.kind === "ignored") {
          return;
        }

        if (parsed.kind === "replayComplete") {
          replayingRef.current = false;
          if (replayDeliveriesRef.current.length > 0) {
            const replayDeliveries = replayDeliveriesRef.current;
            setDeliveries((current) =>
              replayDeliveries.reduce(
                (merged, ball) => mergeDelivery(merged, ball).deliveries,
                current,
              ),
            );
          }
          if (replayScorecardRef.current) {
            setScorecard(replayScorecardRef.current);
          }
          if (replayCountRef.current > 0) {
            setReceivedCount((count) => count + replayCountRef.current);
          }
          setLastSeq(lastSeqRef.current);
          replayDeliveriesRef.current = [];
          replayScorecardRef.current = null;
          replayCountRef.current = 0;
          return;
        }

        if (parsed.kind === "scorecard") {
          if (replayingRef.current) {
            replayScorecardRef.current = parsed.scorecard;
          } else {
            setScorecard(parsed.scorecard);
          }
          return;
        }

        if (parsed.kind === "commentary") {
          if (replayingRef.current) {
            replayDeliveriesRef.current = applyCommentaryPatch(
              replayDeliveriesRef.current,
              parsed.patch,
            );
          } else {
            setDeliveries((prev) => applyCommentaryPatch(prev, parsed.patch));
          }
          return;
        }

        if (parsed.kind === "chatMessage") {
          setChatMessages((current) => {
            const byId = new Map(current.map((message) => [message.id, message]));
            byId.set(parsed.message.id, parsed.message);
            return [...byId.values()].sort((a, b) =>
              a.createdAt.localeCompare(b.createdAt),
            ).slice(-100);
          });
          return;
        }

        if (parsed.kind === "chatDeleted") {
          if (parsed.matchId === configRef.current.matchId) {
            setDeletedChatMessageIds((current) =>
              current.includes(parsed.messageId) ? current : [...current, parsed.messageId],
            );
            setChatMessages((current) =>
              current.filter((message) => message.id !== parsed.messageId),
            );
          }
          return;
        }

        if (parsed.kind === "leaderboard") {
          setLeaderboardRevision((revision) => revision + 1);
          return;
        }

        if (parsed.ball.seq !== null && parsed.ball.seq > lastSeqRef.current) {
          lastSeqRef.current = parsed.ball.seq;
          if (!replayingRef.current) {
            setLastSeq(parsed.ball.seq);
          }
        }

        if (parsed.scorecard) {
          if (replayingRef.current) {
            replayScorecardRef.current = parsed.scorecard;
          } else {
            setScorecard(parsed.scorecard);
          }
        }

        const isNewDelivery = !seenKeysRef.current.has(parsed.ball.key) &&
          !(parsed.ball.id !== null && seenKeysRef.current.has(`id:${parsed.ball.match_id}:${parsed.ball.id}`));
        if (isNewDelivery) {
          seenKeysRef.current.add(parsed.ball.key);
          if (parsed.ball.id !== null) {
            seenKeysRef.current.add(`id:${parsed.ball.match_id}:${parsed.ball.id}`);
          }
          if (seenKeysRef.current.size > 5_000) {
            const firstKey = seenKeysRef.current.values().next().value;
            if (firstKey !== undefined) {
              seenKeysRef.current.delete(firstKey);
            }
          }
          if (replayingRef.current) {
            replayCountRef.current += 1;
          } else {
            setReceivedCount((count) => count + 1);
          }
        }

        if (replayingRef.current) {
          replayDeliveriesRef.current = mergeDelivery(
            replayDeliveriesRef.current,
            parsed.ball,
          ).deliveries;
        } else {
          if (isNewDelivery) {
            setLiveDelivery(parsed.ball);
          }
          setDeliveries((prev) => mergeDelivery(prev, parsed.ball).deliveries);
        }
      };

      ws.onerror = () => {
        // Browsers always emit onclose right after onerror; handle transition there.
      };

      ws.onclose = () => {
        if (!mountedRef.current || generation !== generationRef.current) {
          return;
        }
        socketRef.current = null;

        if (pausedRef.current) {
          setStatus("closed");
          return;
        }

        const nextAttempt = attemptRef.current + 1;
        attemptRef.current = nextAttempt;
        setReconnectAttempt(nextAttempt);
        setStatus("reconnecting");

        const baseDelay = Math.min(
          MAX_BACKOFF_MS,
          INITIAL_BACKOFF_MS * Math.pow(1.7, nextAttempt - 1),
        );
        const jitter = Math.random() * 400;
        retryTimerRef.current = window.setTimeout(() => {
          connect(true);
        }, Math.round(baseDelay + jitter));
      };
    },
    [clearRetryTimer, closeCurrentSocket],
  );

  useEffect(() => {
    mountedRef.current = true;
    pausedRef.current = false;
    lastSeqRef.current = config.initialSince;
    seenKeysRef.current = new Set(
      initialDeliveries.flatMap((ball) => [
        ball.key,
        ...(ball.id ? [`id:${ball.match_id}:${ball.id}`] : []),
      ]),
    );
    attemptRef.current = 0;

    setPaused(false);
    setDeliveries(initialDeliveries.slice());
    setChatMessages([]);
    setDeletedChatMessageIds([]);
    setLeaderboardRevision(0);
    setLiveDelivery(null);
    setScorecard(null);
    setLastSeq(config.initialSince);
    setReceivedCount(0);
    setIgnoredMalformedCount(0);
    setReconnectAttempt(0);
    replayingRef.current = true;
    replayDeliveriesRef.current = [];
    replayScorecardRef.current = null;
    replayCountRef.current = 0;

    if (enabled) connect(false);

    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      clearRetryTimer();
      closeCurrentSocket();
    };
  }, [
    enabled,
    initialDeliveries,
    config.wsBaseUrl,
    config.matchId,
    config.initialSince,
    connect,
    clearRetryTimer,
    closeCurrentSocket,
  ]);

  const pause = useCallback(() => {
    pausedRef.current = true;
    setPaused(true);
    generationRef.current += 1;
    clearRetryTimer();
    closeCurrentSocket();
    setStatus("closed");
  }, [clearRetryTimer, closeCurrentSocket]);

  const resume = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
    attemptRef.current = 0;
    setReconnectAttempt(0);
    connect(false);
  }, [connect]);

  const reconnect = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    attemptRef.current = 0;
    setReconnectAttempt(0);
    connect(true);
  }, [connect]);

  return {
    status,
    paused,
    deliveries,
    chatMessages,
    deletedChatMessageIds,
    leaderboardRevision,
    scorecard,
    lastSeq,
    receivedCount,
    ignoredMalformedCount,
    reconnectAttempt,
    activeUrl,
    liveDelivery,
    pause,
    resume,
    reconnect,
  };
}
