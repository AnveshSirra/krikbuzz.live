import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GEMINI_MODEL } from "../config/env.js";
import { callGeminiGenerateContent } from "./gemini.js";

const originalGeminiApiKey = process.env.GEMINI_API_KEY;
const originalGeminiModel = process.env.GEMINI_MODEL;

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function makeGeminiResponse(text: string, finishReason = "STOP"): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason,
          content: {
            parts: [{ text }],
          },
        },
      ],
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

describe("callGeminiGenerateContent", () => {
  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  afterAll(() => {
    restoreEnv("GEMINI_API_KEY", originalGeminiApiKey);
    restoreEnv("GEMINI_MODEL", originalGeminiModel);
  });

  it("returns missing_api_key without calling fetch when GEMINI_API_KEY is unset", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const result = await callGeminiGenerateContent({
      contents: "Hello",
      fetchImpl: fetchMock,
    });

    expect(result).toEqual({
      ok: false,
      reason: "missing_api_key",
      message: "GEMINI_API_KEY is not configured.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the key strictly in x-goog-api-key with default model and temperature 0", async () => {
    process.env.GEMINI_API_KEY = "super-secret-key";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(makeGeminiResponse("  Clean drive for four.  "));

    const result = await callGeminiGenerateContent({
      systemInstruction: "Be concise.",
      contents: "Over 1.1: 4 runs",
      maxOutputTokens: 64,
      fetchImpl: fetchMock,
    });

    expect(result).toEqual({
      ok: true,
      text: "Clean drive for four.",
      model: DEFAULT_GEMINI_MODEL,
      status: 200,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_GEMINI_MODEL)}:generateContent`,
    );
    expect(String(url)).not.toContain("super-secret-key");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "x-goog-api-key": "super-secret-key",
    });

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      systemInstruction: {
        parts: [{ text: "Be concise." }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: "Over 1.1: 4 runs" }],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 64,
      },
    });
  });

  it("supports structured contents, custom model, and custom temperature without maxOutputTokens", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-env-model";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(makeGeminiResponse("Sharp bouncer."));

    const result = await callGeminiGenerateContent({
      contents: [{ role: "user", parts: [{ text: "Dot ball" }] }],
      temperature: 0.4,
      fetchImpl: fetchMock,
    });

    expect(result.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/models/gemini-env-model:generateContent");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.generationConfig).toEqual({ temperature: 0.4 });
    expect(body).not.toHaveProperty("systemInstruction");
  });

  it("handles HTTP 429 and invalid model 404 without leaking secrets or response body", async () => {
    process.env.GEMINI_API_KEY = "do-not-leak-key";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("quota exceeded do-not-leak-key", { status: 429 }))
      .mockResolvedValueOnce(new Response("model not found do-not-leak-key", { status: 404 }));

    const rateLimited = await callGeminiGenerateContent({
      contents: "ball",
      fetchImpl: fetchMock,
    });
    const notFound = await callGeminiGenerateContent({
      contents: "ball",
      model: "bad-model",
      fetchImpl: fetchMock,
    });

    expect(rateLimited).toEqual({
      ok: false,
      reason: "http_error",
      model: DEFAULT_GEMINI_MODEL,
      status: 429,
      message: "Gemini request failed with HTTP 429.",
    });
    expect(JSON.stringify(rateLimited)).not.toContain("do-not-leak-key");

    expect(notFound).toEqual({
      ok: false,
      reason: "http_error",
      model: "bad-model",
      status: 404,
      message: "Gemini request failed with HTTP 404.",
    });
    expect(JSON.stringify(notFound)).not.toContain("do-not-leak-key");
  });

  it("handles network errors without leaking raw error messages", async () => {
    process.env.GEMINI_API_KEY = "secret-token-value";
    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("connect failed with key secret-token-value"));

    const result = await callGeminiGenerateContent({
      contents: "ball",
      fetchImpl: fetchMock,
    });

    expect(result).toEqual({
      ok: false,
      reason: "request_failed",
      model: DEFAULT_GEMINI_MODEL,
      message: "Gemini request failed.",
    });
    expect(JSON.stringify(result)).not.toContain("secret-token-value");
  });

  it("aborts and returns timeout when the request exceeds timeoutMs", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>((_url, init) => (
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        });
      })
    ));

    const result = await callGeminiGenerateContent({
      contents: "ball",
      timeoutMs: 25,
      fetchImpl: fetchMock,
    });

    expect(result).toEqual({
      ok: false,
      reason: "timeout",
      model: DEFAULT_GEMINI_MODEL,
      message: "Gemini request timed out after 25ms.",
    });
  });

  it("returns empty_response, blocked, and invalid_response for non-text payloads", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(makeGeminiResponse("   "))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 }),
      )
      .mockResolvedValueOnce(makeGeminiResponse("ignored", "SAFETY"))
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }));

    expect((await callGeminiGenerateContent({ contents: "a", fetchImpl: fetchMock })))
      .toMatchObject({ ok: false, reason: "empty_response" });
    expect((await callGeminiGenerateContent({ contents: "b", fetchImpl: fetchMock })))
      .toMatchObject({ ok: false, reason: "empty_response" });
    expect((await callGeminiGenerateContent({ contents: "c", fetchImpl: fetchMock })))
      .toMatchObject({ ok: false, reason: "blocked" });
    expect((await callGeminiGenerateContent({ contents: "d", fetchImpl: fetchMock })))
      .toMatchObject({ ok: false, reason: "blocked" });
    expect((await callGeminiGenerateContent({ contents: "e", fetchImpl: fetchMock })))
      .toMatchObject({ ok: false, reason: "invalid_response" });
  });
});
