import { getGeminiApiKey, getGeminiModel } from "../config/env.js";

export const DEFAULT_GEMINI_TIMEOUT_MS = 4_000;

export interface GeminiContentPart {
  text: string;
}

export interface GeminiContent {
  role?: string;
  parts: GeminiContentPart[];
}

export interface GeminiGenerateContentOptions {
  systemInstruction?: string;
  contents: string | GeminiContent[];
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

export type GeminiErrorReason =
  | "missing_api_key"
  | "http_error"
  | "timeout"
  | "request_failed"
  | "blocked"
  | "invalid_response"
  | "empty_response";

export type GeminiGenerateContentResult =
  | {
      ok: true;
      text: string;
      model: string;
      status: number;
    }
  | {
      ok: false;
      reason: GeminiErrorReason;
      model?: string;
      status?: number;
      message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeContents(contents: string | GeminiContent[]): GeminiContent[] {
  if (typeof contents === "string") {
    return [
      {
        role: "user",
        parts: [{ text: contents }],
      },
    ];
  }
  return contents;
}

function extractResponseText(
  payload: unknown,
  model: string,
  status: number,
): GeminiGenerateContentResult {
  if (!isRecord(payload)) {
    return {
      ok: false,
      reason: "invalid_response",
      model,
      status,
      message: "Gemini returned an invalid response payload.",
    };
  }

  const promptFeedback = payload.promptFeedback;
  if (
    isRecord(promptFeedback) &&
    typeof promptFeedback.blockReason === "string" &&
    promptFeedback.blockReason.trim().length > 0
  ) {
    return {
      ok: false,
      reason: "blocked",
      model,
      status,
      message: "Gemini blocked the request.",
    };
  }

  const candidates = payload.candidates;
  if (!Array.isArray(candidates)) {
    return {
      ok: false,
      reason: "invalid_response",
      model,
      status,
      message: "Gemini response did not include candidates.",
    };
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      reason: "empty_response",
      model,
      status,
      message: "Gemini returned no candidates.",
    };
  }

  const candidate = candidates[0];
  if (!isRecord(candidate)) {
    return {
      ok: false,
      reason: "invalid_response",
      model,
      status,
      message: "Gemini returned an invalid candidate.",
    };
  }

  if (candidate.finishReason === "SAFETY") {
    return {
      ok: false,
      reason: "blocked",
      model,
      status,
      message: "Gemini blocked the candidate for safety.",
    };
  }

  const content = candidate.content;
  if (!isRecord(content) || !Array.isArray(content.parts)) {
    return {
      ok: false,
      reason: "invalid_response",
      model,
      status,
      message: "Gemini candidate did not include content parts.",
    };
  }

  const text = content.parts
    .map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();

  if (!text) {
    return {
      ok: false,
      reason: "empty_response",
      model,
      status,
      message: "Gemini returned an empty response.",
    };
  }

  return {
    ok: true,
    text,
    model,
    status,
  };
}

export async function callGeminiGenerateContent(
  options: GeminiGenerateContentOptions,
): Promise<GeminiGenerateContentResult> {
  const apiKey = options.apiKey !== undefined
    ? (options.apiKey.trim() || undefined)
    : getGeminiApiKey();

  if (!apiKey) {
    return {
      ok: false,
      reason: "missing_api_key",
      message: "GEMINI_API_KEY is not configured.",
    };
  }

  const model = options.model?.trim() || getGeminiModel();
  const temperature =
    typeof options.temperature === "number" && Number.isFinite(options.temperature)
      ? options.temperature
      : 0;
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_GEMINI_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  const generationConfig: Record<string, unknown> = { temperature };
  if (typeof options.maxOutputTokens === "number" && options.maxOutputTokens > 0) {
    generationConfig.maxOutputTokens = options.maxOutputTokens;
  }

  const body: Record<string, unknown> = {
    contents: normalizeContents(options.contents),
    generationConfig,
  };
  if (options.systemInstruction !== undefined) {
    body.systemInstruction = {
      parts: [{ text: options.systemInstruction }],
    };
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        reason: "http_error",
        model,
        status: response.status,
        message: `Gemini request failed with HTTP ${response.status}.`,
      };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return {
        ok: false,
        reason: "invalid_response",
        model,
        status: response.status,
        message: "Gemini returned invalid JSON.",
      };
    }

    return extractResponseText(payload, model, response.status);
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
    return {
      ok: false,
      reason: isTimeout ? "timeout" : "request_failed",
      model,
      message: isTimeout
        ? `Gemini request timed out after ${timeoutMs}ms.`
        : "Gemini request failed.",
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}
