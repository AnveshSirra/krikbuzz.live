import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  getInningsSummary,
  getUserFacingError,
  requestJson,
  resolveApiBaseUrl,
} from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("web API helpers", () => {
  it("derives the HTTP API origin from the websocket URL", () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    expect(resolveApiBaseUrl("wss://example.test/ws")).toBe("https://example.test");
    expect(resolveApiBaseUrl("ws://localhost:3001/ws")).toBe("http://localhost:3001");
  });

  it("surfaces moderation rejections as actionable chat feedback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ error: "Message contains a blocked term." }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const error = await requestJson("http://localhost:3001", "/api/matches/demo/chat", {
      method: "POST",
      body: { text: "rejected" },
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(getUserFacingError(error)).toBe("Message not sent: Message contains a blocked term.");
  });

  it("requests the innings summary endpoint with optional innings and abort signal", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ innings: 2, summary: "6/0 in 0.2 overs" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const result = await getInningsSummary("http://localhost:3001", "demo", {
      innings: 2,
      signal: controller.signal,
    });

    expect(result.innings).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3001/api/matches/demo/innings-summary?innings=2",
      expect.objectContaining({ method: "GET", signal: controller.signal }),
    );

    await getInningsSummary("http://localhost:3001", "demo");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "http://localhost:3001/api/matches/demo/innings-summary",
    );
  });

  it("includes Retry-After in rate-limit feedback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ error: "Too many messages. Please slow down." }), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "7" },
        }),
      ),
    );

    const error = await requestJson("http://localhost:3001", "/api/matches/demo/chat", {
      method: "POST",
      body: { text: "hello" },
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(getUserFacingError(error)).toBe("Too many requests. Try again in 7 seconds.");
  });
});
