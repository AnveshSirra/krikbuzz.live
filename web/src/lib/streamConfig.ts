import type { StreamConfig } from "../types/match";

export const DEFAULT_WS_URL = "wss://krikbuzz-live-y46q.onrender.com/ws";
export const DEFAULT_MATCH_ID = "demo";

function parseNonNegativeInt(raw: string | null | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 0;
  const value = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function stripTrailingQuery(rawUrl: string): { base: string; matchId?: string; since?: string } {
  try {
    const parsed = new URL(rawUrl);
    const matchId = parsed.searchParams.get("matchId") ?? undefined;
    const since = parsed.searchParams.get("since") ?? undefined;
    parsed.search = "";
    return { base: parsed.toString(), matchId, since };
  } catch {
    return { base: DEFAULT_WS_URL };
  }
}

export function resolveStreamConfig(
  search: string = typeof window !== "undefined" ? window.location.search : "",
  env: { VITE_WS_URL?: string; VITE_MATCH_ID?: string } = import.meta.env,
): StreamConfig {
  const params = new URLSearchParams(search);
  const envWsRaw = env.VITE_WS_URL?.trim();
  const queryWsRaw = params.get("wsUrl")?.trim();

  const rawWs = queryWsRaw || envWsRaw || DEFAULT_WS_URL;
  const parsedWs = stripTrailingQuery(rawWs);

  const matchId =
    params.get("matchId")?.trim() ||
    env.VITE_MATCH_ID?.trim() ||
    parsedWs.matchId?.trim() ||
    DEFAULT_MATCH_ID;

  const initialSince = parseNonNegativeInt(params.get("since") ?? parsedWs.since);

  return {
    wsBaseUrl: parsedWs.base,
    matchId,
    initialSince,
  };
}

export function buildStreamUrl(config: StreamConfig, since: number): string {
  const url = new URL(config.wsBaseUrl);
  url.searchParams.set("matchId", config.matchId);
  const safeSince = Number.isSafeInteger(since) && since >= 0 ? since : 0;
  url.searchParams.set("since", String(safeSince));
  return url.toString();
}
