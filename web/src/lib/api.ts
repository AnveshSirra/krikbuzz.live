import { DEFAULT_WS_URL } from "./streamConfig";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "fan" | "admin" | "moderator";
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveApiBaseUrl(wsBaseUrl?: string): string {
  const explicitBase = import.meta.env.VITE_API_BASE_URL?.trim();
  if (explicitBase) {
    return explicitBase.replace(/\/+$/, "");
  }

  if (
    typeof window !== "undefined" &&
    (window.location.port === "5173" || window.location.port === "5174") &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  ) {
    return "http://localhost:3001";
  }

  const url = new URL(wsBaseUrl?.trim() || DEFAULT_WS_URL);
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname = url.pathname.replace(/\/ws\/?$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/+$/, "");
}

export interface ApiRequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

export async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "Unable to connect. Check your connection and try again.");
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : `Request failed (${response.status}).`;
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw new ApiError(
      response.status,
      message,
      Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null,
    );
  }

  return payload as T;
}

export interface InningsSummaryHighlight {
  seq: number;
  overBall: string;
  striker: string | null;
  bowler: string | null;
  runs: number;
  runsOffBat: number;
  extras: number;
  isLegal: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary: string | null;
}

export interface InningsSummaryWicket {
  seq: number;
  overBall: string;
  dismissedPlayer: string | null;
  wicketType: string;
  bowler: string | null;
}

export interface InningsSummaryAggregates {
  innings: number;
  deliveryCount: number;
  legalBalls: number;
  runs: number;
  wickets: number;
  extras: number;
  fours: number;
  sixes: number;
  dotBalls: number;
  runRate: number;
  overs: string;
  topScorer: { player: string; runs: number; ballsFaced: number } | null;
  topBowler: { player: string; wickets: number; runsConceded: number; overs: string } | null;
  wicketsList: InningsSummaryWicket[];
  keyDeliveries: InningsSummaryHighlight[];
}

export interface InningsSummaryResponse {
  matchId: string;
  innings: number;
  inningsOptions: number[];
  hasDeliveries: boolean;
  summary: string;
  source: "gemini" | "fallback";
  scorecard: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
  aggregates: InningsSummaryAggregates;
}

export interface GetInningsSummaryOptions {
  innings?: number;
  signal?: AbortSignal;
}

export async function getInningsSummary(
  apiBaseUrl: string,
  matchId: string,
  options: GetInningsSummaryOptions = {},
): Promise<InningsSummaryResponse> {
  const inningsQuery =
    options.innings === undefined ? "" : `?innings=${encodeURIComponent(String(options.innings))}`;
  return requestJson<InningsSummaryResponse>(
    apiBaseUrl,
    `/api/matches/${encodeURIComponent(matchId)}/innings-summary${inningsQuery}`,
    { signal: options.signal },
  );
}

export function getUserFacingError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 422) {
      return `Message not sent: ${error.message}`;
    }
    if (error.status === 429) {
      return error.retryAfterSeconds
        ? `Too many requests. Try again in ${error.retryAfterSeconds} seconds.`
        : "Too many requests. Please wait and try again.";
    }
    if (error.status === 401) {
      return "Please sign in again to continue.";
    }
    if (error.status === 403) {
      return error.message || "You do not have permission to do that.";
    }
    return error.message;
  }

  if (error instanceof Error && error.name === "AbortError") {
    return "The request was cancelled.";
  }
  return "Something went wrong. Please try again.";
}
