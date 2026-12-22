import type { IncomingMessage, Server } from "node:http";
import WebSocket, { WebSocketServer } from "ws";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { parseSince } from "../http/sequence.js";
import { loadMatchReplay } from "./replay.js";
import {
  subscribeToCommittedBalls,
  type CommittedBall,
} from "./ballPublisher.js";

interface BufferedBall {
  seq: number;
  frame: string;
}

interface ClientState {
  socket: WebSocket;
  channelKey: string;
  since: number;
  lastSentSeq: number;
  replaying: boolean;
  buffer: BufferedBall[];
  alive: boolean;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maximumBufferedBalls = 10_000;
const maximumBufferedBytes = 1_048_576;
const heartbeatIntervalMs = 30_000;

function logWebSocketError(context: string, error: unknown): void {
  console.error(context, {
    code: getErrorCode(error) ?? "unknown",
    message: getSafeErrorMessage(error),
  });
}

export class WebSocketHub {
  private readonly webSocketServer = new WebSocketServer({ noServer: true });
  private readonly clientsByMatch = new Map<string, Set<ClientState>>();
  private readonly clientsBySocket = new WeakMap<WebSocket, ClientState>();
  private readonly unsubscribe: () => void;
  private readonly heartbeat: NodeJS.Timeout;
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

  constructor(server: Server) {
    this.server = server;
    this.server.on("upgrade", this.handleUpgrade);
    this.unsubscribe = subscribeToCommittedBalls((ball) => this.broadcast(ball));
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
      lastSentSeq: since,
      replaying: true,
      buffer: [],
      alive: true,
    };

    this.addClient(state);
    socket.on("pong", () => {
      state.alive = true;
    });
    socket.on("close", () => this.removeClient(state));
    socket.on("error", (error) => {
      logWebSocketError("WebSocket client error.", error);
      socket.terminate();
    });

    const match = await loadMatchReplay(channelKey, since);
    if (!match) {
      socket.close(1008, "Unknown match");
      return;
    }

    for (const event of match.balls) {
      if (event.seq <= state.lastSentSeq || socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (!this.send(state, event.seq, JSON.stringify(event))) {
        return;
      }
    }

    state.buffer.sort((left, right) => left.seq - right.seq);
    while (state.buffer.length > 0 && socket.readyState === WebSocket.OPEN) {
      const buffered = state.buffer.splice(0);
      for (const ball of buffered) {
        if (ball.seq > state.lastSentSeq && !this.send(state, ball.seq, ball.frame)) {
          return;
        }
      }
    }
    state.replaying = false;
    state.buffer = [];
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
        if (client.buffer.length >= maximumBufferedBalls) {
          client.socket.close(1013, "Replay is taking too long");
          continue;
        }
        client.buffer.push({ seq: ball.seq, frame: ball.frame });
      } else if (ball.seq > client.lastSentSeq) {
        this.send(client, ball.seq, ball.frame);
      }
    }
  }

  private send(state: ClientState, seq: number, frame: string): boolean {
    if (state.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (state.socket.bufferedAmount > maximumBufferedBytes) {
      state.socket.close(1013, "Client is too slow");
      return false;
    }

    try {
      state.socket.send(frame, (error) => {
        if (error) {
          logWebSocketError("WebSocket send failed.", error);
          state.socket.terminate();
        }
      });
      state.lastSentSeq = seq;
      return true;
    } catch (error) {
      logWebSocketError("WebSocket send failed.", error);
      state.socket.terminate();
      return false;
    }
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

export function attachWebSocketHub(server: Server): WebSocketHub {
  return new WebSocketHub(server);
}
