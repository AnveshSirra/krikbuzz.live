import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, getUserFacingError, requestJson, resolveApiBaseUrl } from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("web API helpers", () => {
  it("derives the HTTP API origin from the websocket URL", () => {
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
