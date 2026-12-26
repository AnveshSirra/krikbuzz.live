import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { poolQueryMock } = vi.hoisted(() => ({ poolQueryMock: vi.fn() }));

vi.mock("../db/pool.js", () => ({
  pool: { query: poolQueryMock },
}));

import {
  publishCommentaryUpdate,
  publishCommittedBall,
  type PersistedBall,
} from "./ballPublisher.js";
import { publishChatDeleted, publishChatMessage } from "./chatPublisher.js";
import { attachWebSocketHub, type WebSocketHub } from "./webSocketHub.js";
import type { Scorecard } from "../scorecard.js";

const matchA = "00000000-0000-4000-8000-000000000001";
const matchB = "00000000-0000-4000-8000-000000000002";
const scorecard: Scorecard = {
  runs: 1,
  wickets: 0,
  legalBalls: 1,
  overs: "0.1",
  runRate: 6,
};

interface Client {
  socket: WebSocket;
  messages: Array<Record<string, unknown>>;
}

interface WebSocketWithTransport extends WebSocket {
  _socket: import("node:stream").Duplex;
}

let server: Server;
let hub: WebSocketHub;
let baseUrl: string;

function makeBall(
  seq: number,
  matchId = matchA,
  innings = 1,
  commentary = "Worked for one.",
): PersistedBall {
  return {
    id: `ball-${seq}`,
    seq,
    match_id: matchId,
    innings,
    over_number: 1,
    ball_in_over: seq,
    runs_off_bat: 1,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: "Arjun Rao",
    non_striker: "Kabir Sen",
    bowler: "Dev Malhotra",
    commentary,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)),
  };
}

function makeReplayRow(
  ball: PersistedBall | null,
  slug = "demo",
  totals = { runs: 0, wickets: 0, legal_balls: 0 },
) {
  return {
    target_id: slug === "demo" ? matchA : slug === "match-b" ? matchB : matchA,
    target_slug: slug,
    ball,
    score_runs: ball ? totals.runs : null,
    score_wickets: ball ? totals.wickets : null,
    score_legal_balls: ball ? totals.legal_balls : null,
  };
}

function openSocket(matchId: string, since?: string, batchReplay = false): Promise<Client> {
  const url = new URL("/ws", baseUrl);
  url.searchParams.set("matchId", matchId);
  if (since !== undefined) {
    url.searchParams.set("since", since);
  }
  if (batchReplay) {
    url.searchParams.set("batchReplay", "1");
  }

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const client: Client = { socket, messages: [] };
    socket.on("message", (data) => {
      client.messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    socket.once("open", () => resolve(client));
    socket.once("error", reject);
  });
}

async function waitForMessages(client: Client, count: number, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (client.messages.length < count && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(client.messages).toHaveLength(count);
}

async function waitForCondition(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!condition() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
}

beforeEach(async () => {
  poolQueryMock.mockReset();
  server = createServer();
  hub = attachWebSocketHub(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  poolQueryMock.mockImplementation(async (sql: string, values: unknown[] = []) => {
    if (/WITH target_match AS/i.test(sql)) {
      const requestedId = values[0];
      if (requestedId === "demo") {
        return { rows: [makeReplayRow(null)] };
      }
      if (requestedId === matchA) {
        return { rows: [makeReplayRow(null, "match-a")] };
      }
      if (requestedId === matchB) {
        return { rows: [makeReplayRow(null, "match-b")] };
      }
      return { rows: [] };
    }
    throw new Error(`Unexpected SQL in WebSocket test: ${sql}`);
  });
});

afterEach(async () => {
  await hub.close();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe("WebSocket live ball feed", () => {
  it("signals replay completion only to clients requesting batched replay", async () => {
    const client = await openSocket("demo", undefined, true);
    await waitForMessages(client, 1);
    expect(client.messages).toEqual([{ type: "replay:complete" }]);
    client.socket.close();
  });

  it("broadcasts chat messages and deletions to clients in the match room", async () => {
    const client = await openSocket("demo");
    const message = {
      id: "00000000-0000-4000-8000-000000000020",
      matchId: "demo",
      userId: "00000000-0000-4000-8000-000000000030",
      userName: "A Fan",
      body: "Four!",
      createdAt: "2026-10-01T10:00:00.000Z",
    };

    publishChatMessage(matchA, message);
    publishChatDeleted(matchA, "demo", message.id);
    await waitForMessages(client, 2);

    expect(client.messages).toEqual([
      { type: "chat:message", message },
      { type: "chat:deleted", matchId: "demo", messageId: message.id },
    ]);
    client.socket.close();
  });

  it("broadcasts transient commentary updates after the ball without altering seq or leaking across matches", async () => {
    const clientA = await openSocket("demo");
    const clientB = await openSocket(matchB);

    publishCommittedBall(matchA, makeBall(10, "demo"), scorecard);
    publishCommentaryUpdate(matchA, "demo", {
      match_id: "demo",
      seq: 10,
      id: "ball-10",
      commentary: "Crisply driven through mid-off for one.",
    });
    publishCommittedBall(matchA, makeBall(11, "demo"), scorecard);

    await waitForMessages(clientA, 3);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(clientA.messages[0]).toMatchObject({ type: "ball", match_id: "demo", seq: 10 });
    expect(clientA.messages[1]).toEqual({
      type: "commentary",
      match_id: "demo",
      seq: 10,
      id: "ball-10",
      commentary: "Crisply driven through mid-off for one.",
    });
    expect(clientA.messages[2]).toMatchObject({ type: "ball", match_id: "demo", seq: 11 });
    expect(clientB.messages).toHaveLength(0);

    clientA.socket.close();
    clientB.socket.close();
  });

  it("replays ordered balls and then sends later live balls with the ball event shape", async () => {
    poolQueryMock.mockImplementation(async (sql: string) => {
      if (/WITH target_match AS/i.test(sql)) {
        return {
          rows: [
            makeReplayRow(makeBall(2, matchA), "demo", { runs: 1, wickets: 0, legal_balls: 1 }),
            makeReplayRow(makeBall(7, matchA), "demo", { runs: 2, wickets: 0, legal_balls: 2 }),
          ],
        };
      }
      throw new Error(`Unexpected SQL in WebSocket test: ${sql}`);
    });

    const client = await openSocket("demo");
    await waitForMessages(client, 2);
    expect(client.messages.map((message) => message.seq)).toEqual([2, 7]);
    expect(client.messages[0]).toMatchObject({
      type: "ball",
      match_id: "demo",
      seq: 2,
      over: 1,
      ball: 2,
      runs: 1,
      legality: true,
      players: {
        striker: "Arjun Rao",
        non_striker: "Kabir Sen",
        bowler: "Dev Malhotra",
      },
    });

    publishCommittedBall(matchA, makeBall(9, "demo"), scorecard);
    await waitForMessages(client, 3);
    expect(client.messages.map((message) => message.seq)).toEqual([2, 7, 9]);
    expect(client.messages[2]).toMatchObject({ type: "ball", seq: 9, scorecard });
  });

  it("buffers a ball committed during replay and sends it once after the replay", async () => {
    let releaseReplay!: (value: { rows: ReturnType<typeof makeReplayRow>[] }) => void;
    let replayQueryStarted = false;
    poolQueryMock.mockImplementation((sql: string) => {
      if (/WITH target_match AS/i.test(sql)) {
        replayQueryStarted = true;
        return new Promise((resolve) => {
          releaseReplay = resolve;
        });
      }
      throw new Error(`Unexpected SQL in WebSocket test: ${sql}`);
    });

    const clientPromise = openSocket("demo");
    await waitForCondition(() => replayQueryStarted);
    publishCommittedBall(matchA, makeBall(3, "demo"), scorecard);
    releaseReplay({
      rows: [
        makeReplayRow(makeBall(1, matchA), "demo", { runs: 1, wickets: 0, legal_balls: 1 }),
        makeReplayRow(makeBall(2, matchA), "demo", { runs: 2, wickets: 0, legal_balls: 2 }),
      ],
    });
    const client = await clientPromise;
    await waitForMessages(client, 3);

    expect(client.messages.map((message) => message.seq)).toEqual([1, 2, 3]);
    publishCommittedBall(matchA, makeBall(4, "demo"), scorecard);
    await waitForMessages(client, 4);
    expect(client.messages.map((message) => message.seq)).toEqual([1, 2, 3, 4]);
  });

  it("reconnects after since, preserving scorecard state and sequence gaps", async () => {
    poolQueryMock.mockImplementation(async (sql: string) => {
      if (/WITH target_match AS/i.test(sql)) {
        return {
          rows: [makeReplayRow(
            makeBall(6, matchA),
            "demo",
            { runs: 4, wickets: 0, legal_balls: 3 },
          )],
        };
      }
      throw new Error(`Unexpected SQL in WebSocket test: ${sql}`);
    });

    const client = await openSocket("demo", "2");
    await waitForMessages(client, 1);
    expect(client.messages[0]).toMatchObject({
      type: "ball",
      seq: 6,
      scorecard: { runs: 4, legalBalls: 3, overs: "0.3" },
    });
  });

  it("keeps match feeds isolated", async () => {
    const clientA1 = await openSocket(matchA);
    const clientA2 = await openSocket(matchA);
    const clientB = await openSocket(matchB);
    publishCommittedBall(matchA, makeBall(5, matchA), scorecard);

    await waitForMessages(clientA1, 1);
    await waitForMessages(clientA2, 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(clientB.messages).toHaveLength(0);
    expect(clientA1.messages[0]).toMatchObject({ match_id: matchA, seq: 5 });
    expect(clientA2.messages[0]).toMatchObject({ match_id: matchA, seq: 5 });
  });

  it("fans a live ball out to 50 clients within one second", async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => openSocket(matchA)),
    );
    const startedAt = performance.now();
    publishCommittedBall(matchA, makeBall(12, matchA), scorecard);
    await Promise.all(clients.map((client) => waitForMessages(client, 1)));
    const elapsedMs = performance.now() - startedAt;

    expect(clients.map((client) => client.messages[0]!.seq)).toEqual(
      Array(50).fill(12),
    );
    expect(new Set(clients.map((client) => JSON.stringify(client.messages[0]))).size).toBe(1);
    expect(elapsedMs).toBeLessThan(1_000);
  });

  it("replays 20,000 balls in order and flushes replay-time live balls at the end", async () => {
    const history = Array.from({ length: 20_000 }, (_, index) => {
      const seq = index + 1;
      return makeReplayRow(
        makeBall(seq, matchA),
        "demo",
        { runs: seq, wickets: 0, legal_balls: seq },
      );
    });
    poolQueryMock.mockImplementation(async (sql: string) => {
      if (/WITH target_match AS/i.test(sql)) {
        return { rows: history };
      }
      throw new Error(`Unexpected SQL in WebSocket test: ${sql}`);
    });

    const client = await openSocket("demo");
    await waitForCondition(() => client.messages.length >= 32);
    publishCommittedBall(matchA, makeBall(20_001, "demo"), scorecard);
    await waitForMessages(client, 20_001, 30_000);

    const sequences = client.messages.map((message) => message.seq);
    expect(sequences).toHaveLength(20_001);
    expect(sequences[0]).toBe(1);
    expect(sequences[19_999]).toBe(20_000);
    expect(sequences[20_000]).toBe(20_001);
    expect(new Set(sequences).size).toBe(20_001);
    expect(client.socket.readyState).toBe(WebSocket.OPEN);
  });

  it("disconnects a client that stops draining replay data", async () => {
    await hub.close();
    hub = attachWebSocketHub(server, { drainTimeoutMs: 100 });

    const commentary = "x".repeat(1_000);
    const history = Array.from({ length: 20_000 }, (_, index) => {
      const seq = index + 1;
      return makeReplayRow(
        makeBall(seq, matchA, 1, commentary),
        "demo",
        { runs: seq, wickets: 0, legal_balls: seq },
      );
    });
    poolQueryMock.mockImplementation(async (sql: string) => {
      if (/WITH target_match AS/i.test(sql)) {
        return { rows: history };
      }
      throw new Error(`Unexpected SQL in WebSocket test: ${sql}`);
    });

    const client = await openSocket("demo");
    const transportSocket = (client.socket as WebSocketWithTransport)._socket;
    transportSocket.pause();
    const resumeAfterTimeout = setTimeout(() => transportSocket.resume(), 1_500);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Stalled client was not disconnected.")), 5_000);
      transportSocket.once("close", () => {
        clearTimeout(timeout);
        clearTimeout(resumeAfterTimeout);
        resolve();
      });
    });

    expect(transportSocket.destroyed).toBe(true);
  }, 15_000);

  it.each([
    ["not-a-match", undefined, "Invalid matchId or since"],
    ["demo", "-1", "Invalid since"],
    ["demo", "1.5", "Invalid since"],
    [matchB, undefined, "Unknown match"],
  ])("closes invalid connections with policy violation: %s", async (matchId, since, reason) => {
    const url = new URL("/ws", baseUrl);
    url.searchParams.set("matchId", matchId);
    if (since !== undefined) {
      url.searchParams.set("since", since);
    }
    poolQueryMock.mockImplementation(async () => ({ rows: [] }));

    const socket = new WebSocket(url);
    const close = new Promise<[number, string]>((resolve) => {
      socket.once("close", (code, message) => resolve([code, message.toString()]));
    });
    const [code, message] = await close;
    expect(code).toBe(1008);
    expect(message).toBe(reason);
  });
});
