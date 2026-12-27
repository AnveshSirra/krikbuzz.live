import type { IncomingMessage, Server } from "node:http";
import WebSocket, { WebSocketServer } from "ws";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { parseSince } from "../http/sequence.js";
import { loadMatchReplay } from "./replay.js";
import { subscribeToChatEvents, type ChatEvent } from "./chatPublisher.js";
import { ensureMatchRealtimeSubscriptions } from "./subscriptions.js";
import {
  subscribeToCommentaryUpdates,
  subscribeToCommittedBalls,
  subscribeToLeaderboardUpdates,
  type CommentaryUpdate,
  type CommittedBall,
  type LeaderboardUpdate,
} from "./ballPublisher.js";

interface BufferedBall {
  seq: number;
  frame: string;
}

interface ClientState {
  socket: WebSocket;
  channelKey: string;
  since: number;
  batchReplay: boolean;
  lastSentSeq: number;
  replaying: boolean;
  buffer: BufferedBall[];
  liveQueue: BufferedBall[];
  draining: boolean;
  alive: boolean;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maximumBatchBalls = 32;
const maximumBatchBytes = 128 * 1024;
const maximumBufferedBytes = 1_048_576;
const heartbeatIntervalMs = 30_000;
const drainPollIntervalMs = 1;
const defaultDrainTimeoutMs = 3_000;

function logWebSocketError(context: string, error: unknown): void {
  console.error(context, {
    code: getErrorCode(error) ?? "unknown",
    message: getSafeErrorMessage(error),
  });
}

export interface WebSocketHubOptions {
  drainTimeoutMs?: number;
}

export class WebSocketHub {
  private readonly webSocketServer = new WebSocketServer({ noServer: true });
  private readonly clientsByMatch = new Map<string, Set<ClientState>>();
  private readonly clientsBySocket = new WeakMap<WebSocket, ClientState>();
  private readonly unsubscribe: () => void;
  private readonly unsubscribeLeaderboard: () => void;
  private readonly unsubscribeCommentary: () => void;
  private readonly unsubscribeChat: () => void;
  private readonly heartbeat: NodeJS.Timeout;
  private readonly drainTimeoutMs: number;
  private server: Server | undefined;
  private closing = false;

  private readonly handleUpgrade = (
    request: IncomingMessage,
    socket: import("node:stream").Duplex,
    head: Buffer,
  ): void => {
    if (this.closing) {
      socket.destroy();
      return;
    }

    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url ?? "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }

    if (requestUrl.pathname !== "/ws") {
      socket.destroy();
      return;
    }

    this.webSocketServer.handleUpgrade(request, socket, head, (client) => {
      void this.acceptClient(client, requestUrl).catch((error: unknown) => {
        logWebSocketError("WebSocket connection initialization failed.", error);
        if (client.readyState === WebSocket.OPEN) {
          client.close(1011, "Connection initialization failed");
        }
      });
    });
  };

  constructor(server: Server, options: WebSocketHubOptions = {}) {
    this.server = server;
    this.drainTimeoutMs = options.drainTimeoutMs ?? defaultDrainTimeoutMs;
    this.server.on("upgrade", this.handleUpgrade);
    this.unsubscribe = subscribeToCommittedBalls((ball) => this.broadcast(ball));
    this.unsubscribeLeaderboard = subscribeToLeaderboardUpdates(
      (matchId, publicMatchId, update) => this.broadcastLeaderboard(matchId, publicMatchId, update),
    );
    this.unsubscribeCommentary = subscribeToCommentaryUpdates(
      (matchId, publicMatchId, update) => this.broadcastCommentary(matchId, publicMatchId, update),
    );
    this.unsubscribeChat = subscribeToChatEvents(
      (matchId, publicMatchId, event) => this.broadcastChatEvent(matchId, publicMatchId, event),
    );
    this.heartbeat = setInterval(() => this.pingClients(), heartbeatIntervalMs);
    this.heartbeat.unref();
  }

  async close(): Promise<void> {
    if (this.closing) {
      return;
    }
    this.closing = true;
    clearInterval(this.heartbeat);
    this.unsubscribe();
    this.unsubscribeLeaderboard();
    this.unsubscribeCommentary();
    this.unsubscribeChat();
    this.server?.off("upgrade", this.handleUpgrade);
    this.server = undefined;

    const sockets = [...this.webSocketServer.clients];
    const closed = Promise.all(
      sockets.map((socket) => new Promise<void>((resolve) => {
        if (socket.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }

        socket.once("close", () => resolve());
        socket.close(1001, "Server shutting down");
      })),
    );
    const forceTerminate = setTimeout(() => {
      for (const socket of sockets) {
        socket.terminate();
      }
    }, 1_000);
    forceTerminate.unref();

    await closed;
    clearTimeout(forceTerminate);
    await new Promise<void>((resolve) => this.webSocketServer.close(() => resolve()));
    this.clientsByMatch.clear();
  }

  private async acceptClient(socket: WebSocket, requestUrl: URL): Promise<void> {
    const matchIds = requestUrl.searchParams.getAll("matchId");
    const sinceValues = requestUrl.searchParams.getAll("since");
    if (
      matchIds.length !== 1 ||
      sinceValues.length > 1 ||
      (matchIds[0] !== "demo" && !uuidPattern.test(matchIds[0] ?? ""))
    ) {
      socket.close(1008, "Invalid matchId or since");
      return;
    }

    let since: number;
    try {
      since = parseSince(sinceValues[0]);
    } catch {
      socket.close(1008, "Invalid since");
      return;
    }

    const channelKey = matchIds[0] === "demo" ? "demo" : matchIds[0]!.toLowerCase();
    const state: ClientState = {
      socket,
      channelKey,
      since,
      batchReplay: requestUrl.searchParams.get("batchReplay") === "1",
      lastSentSeq: since,
      replaying: true,
      buffer: [],
      liveQueue: [],
      draining: false,
      alive: true,
    };

    // Subscribe before buffering starts so cross-instance events during replay are captured.
    ensureMatchRealtimeSubscriptions(channelKey);
    this.addClient(state);
    socket.on("pong", () => {
      state.alive = true;
    });
    socket.on("close", () => this.removeClient(state));
    socket.on("error", (error) => {
      logWebSocketError("WebSocket client error.", error);
      socket.terminate();
    });

    const match = await loadMatchReplay(channelKey, since, {
      currentInningsOnly: state.batchReplay && since === 0,
    });
    if (!match) {
      this.removeClient(state);
      socket.close(1008, "Unknown match");
      return;
    }

    // Also subscribe by canonical match UUID for cross-instance delivery.
    ensureMatchRealtimeSubscriptions(match.matchId);
    if (match.slug === "demo") {
      ensureMatchRealtimeSubscriptions("demo");
    }

    let replayBatch: BufferedBall[] = [];
    let replayBatchBytes = 0;
    for (const event of match.balls) {
      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }
      if (event.seq <= state.lastSentSeq) {
        continue;
      }

      const frame = JSON.stringify(event);
      const frameBytes = Buffer.byteLength(frame);
      if (
        replayBatch.length > 0 &&
        (replayBatch.length >= maximumBatchBalls ||
          replayBatchBytes + frameBytes > maximumBatchBytes)
      ) {
        if (!(await this.sendBatch(state, replayBatch))) {
          return;
        }
        replayBatch = [];
        replayBatchBytes = 0;
      }

      replayBatch.push({ seq: event.seq, frame });
      replayBatchBytes += frameBytes;
      if (replayBatch.length >= maximumBatchBalls) {
        if (!(await this.sendBatch(state, replayBatch))) {
          return;
        }
        replayBatch = [];
        replayBatchBytes = 0;
      }
    }

    if (replayBatch.length > 0 && !(await this.sendBatch(state, replayBatch))) {
      return;
    }

    state.buffer.sort((left, right) => left.seq - right.seq);
    while (state.buffer.length > 0 && socket.readyState === WebSocket.OPEN) {
      const buffered = this.takeBatch(state.buffer);
      if (!(await this.sendBatch(state, buffered))) {
        return;
      }
    }
    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }
    if (state.batchReplay) {
      socket.send(JSON.stringify({ type: "replay:complete" }), (error) => {
        if (error) {
          logWebSocketError("WebSocket replay completion signal failed.", error);
          this.disconnectSlowClient(state);
        }
      });
    }
    state.replaying = false;
    state.buffer = [];
    this.startLiveDrain(state);
  }

  private addClient(state: ClientState): void {
    this.clientsBySocket.set(state.socket, state);
    const clients = this.clientsByMatch.get(state.channelKey) ?? new Set<ClientState>();
    clients.add(state);
    this.clientsByMatch.set(state.channelKey, clients);
  }

  private removeClient(state: ClientState): void {
    const clients = this.clientsByMatch.get(state.channelKey);
    clients?.delete(state);
    if (clients?.size === 0) {
      this.clientsByMatch.delete(state.channelKey);
    }
  }

  private broadcastLeaderboard(
    matchId: string,
    publicMatchId: string,
    update: LeaderboardUpdate,
  ): void {
    const frame = JSON.stringify(update);
    for (const key of new Set([matchId.toLowerCase(), publicMatchId])) {
      for (const client of this.clientsByMatch.get(key) ?? []) {
        if (client.socket.readyState === WebSocket.OPEN) {
          client.socket.send(frame, (error) => {
            if (error) {
              logWebSocketError("Leaderboard WebSocket send failed.", error);
              this.disconnectSlowClient(client);
            }
          });
        }
      }
    }
  }

  private broadcastCommentary(
    matchId: string,
    publicMatchId: string,
    update: CommentaryUpdate,
  ): void {
    const frame = JSON.stringify(update);
    const recipients = new Set<ClientState>();
    for (const key of new Set([matchId.toLowerCase(), publicMatchId])) {
      for (const client of this.clientsByMatch.get(key) ?? []) {
        recipients.add(client);
      }
    }

    for (const client of recipients) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      try {
        client.socket.send(frame, (error) => {
          if (error) {
            logWebSocketError("Commentary WebSocket send failed.", error);
            this.disconnectSlowClient(client);
          }
        });
      } catch (error) {
        logWebSocketError("Commentary WebSocket send failed.", error);
        this.disconnectSlowClient(client);
      }
    }
  }

  private broadcastChatEvent(
    matchId: string,
    publicMatchId: string,
    event: ChatEvent,
  ): void {
    const frame = JSON.stringify(event);
    const recipients = new Set<ClientState>();
    for (const key of new Set([matchId.toLowerCase(), publicMatchId])) {
      for (const client of this.clientsByMatch.get(key) ?? []) {
        recipients.add(client);
      }
    }

    for (const client of recipients) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      try {
        client.socket.send(frame, (error) => {
          if (error) {
            logWebSocketError("Chat WebSocket send failed.", error);
            this.disconnectSlowClient(client);
          }
        });
      } catch (error) {
        logWebSocketError("Chat WebSocket send failed.", error);
        this.disconnectSlowClient(client);
      }
    }
  }

  private broadcast(ball: CommittedBall): void {
    const recipients = new Set<ClientState>();
    for (const key of new Set([ball.matchId.toLowerCase(), ball.publicMatchId])) {
      for (const client of this.clientsByMatch.get(key) ?? []) {
        recipients.add(client);
      }
    }

    for (const client of recipients) {
      if (ball.seq <= client.since) {
        continue;
      }
      if (client.replaying) {
        client.buffer.push({ seq: ball.seq, frame: ball.frame });
      } else if (ball.seq > client.lastSentSeq) {
        client.liveQueue.push({ seq: ball.seq, frame: ball.frame });
        this.startLiveDrain(client);
      }
    }
  }

  private async sendBatch(state: ClientState, balls: readonly BufferedBall[]): Promise<boolean> {
    if (state.socket.readyState !== WebSocket.OPEN) {
      return false;
    }

    const pending: BufferedBall[] = [];
    let lastQueuedSeq = state.lastSentSeq;
    for (const ball of balls) {
      if (ball.seq > lastQueuedSeq) {
        pending.push(ball);
        lastQueuedSeq = ball.seq;
      }
    }
    if (pending.length === 0) {
      return true;
    }

    try {
      if (state.socket.bufferedAmount > maximumBufferedBytes) {
        if (!(await this.waitForSocketDrain(state))) {
          return false;
        }
      }

      let sendTimeout: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          Promise.all(pending.map((ball) => new Promise<void>((resolve, reject) => {
            state.socket.send(ball.frame, (error) => (error ? reject(error) : resolve()));
          }))),
          new Promise<void>((_resolve, reject) => {
            sendTimeout = setTimeout(
              () => reject(new Error("WebSocket batch send timed out.")),
              this.drainTimeoutMs,
            );
          }),
        ]);
      } finally {
        if (sendTimeout) {
          clearTimeout(sendTimeout);
        }
      }

      if (!(await this.waitForSocketDrain(state))) {
        return false;
      }

      state.lastSentSeq = pending[pending.length - 1]!.seq;
      return true;
    } catch (error) {
      logWebSocketError("WebSocket send failed.", error);
      this.disconnectSlowClient(state);
      return false;
    }
  }

  private takeBatch(queue: BufferedBall[]): BufferedBall[] {
    let count = 0;
    let bytes = 0;
    for (const ball of queue) {
      const frameBytes = Buffer.byteLength(ball.frame);
      if (
        count > 0 &&
        (count >= maximumBatchBalls || bytes + frameBytes > maximumBatchBytes)
      ) {
        break;
      }
      count += 1;
      bytes += frameBytes;
      if (count >= maximumBatchBalls) {
        break;
      }
    }
    return queue.splice(0, count);
  }

  private startLiveDrain(state: ClientState): void {
    if (state.draining || state.liveQueue.length === 0) {
      return;
    }
    void this.drainLiveQueue(state);
  }

  private async drainLiveQueue(state: ClientState): Promise<void> {
    state.draining = true;
    try {
      while (state.liveQueue.length > 0 && state.socket.readyState === WebSocket.OPEN) {
        const batch = this.takeBatch(state.liveQueue);
        if (!(await this.sendBatch(state, batch))) {
          return;
        }
      }
    } finally {
      state.draining = false;
      if (state.liveQueue.length > 0 && state.socket.readyState === WebSocket.OPEN) {
        this.startLiveDrain(state);
      }
    }
  }

  private waitForSocketDrain(state: ClientState): Promise<boolean> {
    if (state.socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve(false);
    }
    if (state.socket.bufferedAmount === 0) {
      return Promise.resolve(true);
    }

    return new Promise((resolve) => {
      let completed = false;
      const finish = (drained: boolean): void => {
        if (completed) {
          return;
        }
        completed = true;
        clearInterval(poll);
        clearTimeout(timeout);
        state.socket.off("close", onClose);
        resolve(drained);
      };
      const checkDrain = (): void => {
        if (state.socket.readyState !== WebSocket.OPEN) {
          finish(false);
        } else if (state.socket.bufferedAmount === 0) {
          finish(true);
        }
      };
      const onClose = (): void => finish(false);
      const poll = setInterval(checkDrain, drainPollIntervalMs);
      const timeout = setTimeout(() => {
        this.disconnectSlowClient(state);
        finish(false);
      }, this.drainTimeoutMs);
      state.socket.once("close", onClose);
      checkDrain();
    });
  }

  private disconnectSlowClient(state: ClientState): void {
    if (state.socket.readyState === WebSocket.CLOSED) {
      return;
    }
    state.socket.close(1013, "Client is too slow");
    const terminateTimeout = setTimeout(() => state.socket.terminate(), 1_000);
    terminateTimeout.unref();
    state.socket.once("close", () => clearTimeout(terminateTimeout));
  }

  private pingClients(): void {
    for (const socket of this.webSocketServer.clients) {
      const state = this.findClient(socket);
      if (!state) {
        continue;
      }
      if (!state.alive) {
        socket.terminate();
        continue;
      }

      state.alive = false;
      try {
        socket.ping();
      } catch (error) {
        logWebSocketError("WebSocket heartbeat failed.", error);
        socket.terminate();
      }
    }
  }

  private findClient(socket: WebSocket): ClientState | undefined {
    return this.clientsBySocket.get(socket);
  }
}

export function attachWebSocketHub(
  server: Server,
  options?: WebSocketHubOptions,
): WebSocketHub {
  return new WebSocketHub(server, options);
}
