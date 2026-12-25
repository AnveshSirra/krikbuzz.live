import WebSocket from "ws";

interface BallMessage {
  type: "ball";
  seq: number;
  created_at: string;
}

interface ReceivedBall {
  message: BallMessage;
  receivedAt: number;
  serialized: string;
}

const clientCount = 50;
const timeoutMs = 20_000;
const transientFrameTypes = new Set([
  "commentary",
  "leaderboard",
  "chat:message",
  "chat:deleted",
]);

function getWebSocketUrl(serverUrl: string, since: number): URL {
  const url = new URL("/ws", serverUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("matchId", "demo");
  url.searchParams.set("since", String(since));
  return url;
}

async function getLatestSequence(serverUrl: string): Promise<number> {
  const url = new URL("/api/matches/demo/balls?since=0", serverUrl);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to read the demo ball feed (HTTP ${response.status}).`);
  }

  const body = await response.json() as { balls?: Array<{ seq?: number }> };
  if (!Array.isArray(body.balls)) {
    throw new Error("The demo ball feed returned an invalid response.");
  }

  return body.balls.reduce((latest, ball) => {
    if (!Number.isInteger(ball.seq) || ball.seq === undefined) {
      throw new Error("The demo ball feed contains an invalid sequence number.");
    }
    return Math.max(latest, ball.seq);
  }, 0);
}

async function main(): Promise<void> {
  const serverUrl = process.argv[2];
  if (!serverUrl) {
    throw new Error("Usage: npm run test:load -- <server-url>");
  }

  const baselineSeq = await getLatestSequence(serverUrl);
  const url = getWebSocketUrl(serverUrl, baselineSeq);
  const sockets: WebSocket[] = [];
  const received = Array.from({ length: clientCount }, () => new Map<number, ReceivedBall>());
  const lastSeqByClient = Array<number>(clientCount).fill(baselineSeq);
  const errors: Error[] = [];
  let cleaningUp = false;

  try {
    await Promise.all(
      received.map((clientReceived, index) => new Promise<void>((resolve, reject) => {
        const socket = new WebSocket(url);
        sockets.push(socket);
        socket.once("open", resolve);
        socket.once("error", (error) => reject(error));
        socket.on("close", (code, reason) => {
          if (!cleaningUp) {
            errors.push(new Error(`Client ${index + 1} closed unexpectedly (${code}: ${reason.toString()}).`));
          }
        });
        socket.on("message", (data) => {
          try {
            const serialized = data.toString();
            const message = JSON.parse(serialized) as { type?: unknown; seq?: unknown };
            if (typeof message.type === "string" && transientFrameTypes.has(message.type)) {
              return;
            }
            if (message.type !== "ball" || !Number.isInteger(message.seq)) {
              errors.push(new Error(`Client ${index + 1} received an invalid ball message.`));
              return;
            }
            const ballMessage = message as BallMessage;
            if (ballMessage.seq <= lastSeqByClient[index]!) {
              errors.push(new Error(
                `Client ${index + 1} received duplicate or out-of-order seq ${ballMessage.seq} (last ${lastSeqByClient[index]}).`,
              ));
              return;
            }
            lastSeqByClient[index] = ballMessage.seq;
            clientReceived.set(ballMessage.seq, {
              message: ballMessage,
              receivedAt: Date.now(),
              serialized,
            });
          } catch {
            errors.push(new Error(`Client ${index + 1} received invalid JSON.`));
          }
        });
      })),
    );

    const catchUpDeadline = Date.now() + timeoutMs;
    let checkpointSeq = baselineSeq;
    let caughtUp = false;
    while (Date.now() < catchUpDeadline) {
      if (errors.length > 0) {
        throw errors[0];
      }

      const observedSeqs = received.flatMap((clientReceived) => [...clientReceived.keys()]);
      const latestObserved = Math.max(baselineSeq, ...observedSeqs);
      if (
        latestObserved > baselineSeq &&
        received.every((clientReceived) =>
          Math.max(baselineSeq, ...clientReceived.keys()) >= latestObserved,
        )
      ) {
        checkpointSeq = latestObserved;
        caughtUp = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (!caughtUp) {
      throw new Error(`All ${clientCount} clients did not catch up to a shared live ball within ${timeoutMs}ms.`);
    }

    let sharedLiveSeqs: number[] = [];
    const liveDeadline = Date.now() + timeoutMs;
    while (Date.now() < liveDeadline) {
      if (errors.length > 0) {
        throw errors[0];
      }

      sharedLiveSeqs = [...received[0]!.keys()]
        .filter((seq) => seq > checkpointSeq)
        .filter((seq) => received.every((clientReceived) => clientReceived.has(seq)));
      if (sharedLiveSeqs.length > 0) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (sharedLiveSeqs.length === 0) {
      throw new Error(`No live ball reached all ${clientCount} clients within ${timeoutMs}ms.`);
    }

    for (const seq of sharedLiveSeqs) {
      const expected = received[0]!.get(seq)!.serialized;
      if (!received.every((clientReceived) => clientReceived.get(seq)!.serialized === expected)) {
        throw new Error(`Clients received different payloads for seq ${seq}.`);
      }
    }

    const firstSharedSeq = Math.min(...sharedLiveSeqs);
    const firstSharedBall = received.map((clientReceived) => clientReceived.get(firstSharedSeq)!);
    const receptionTimes = firstSharedBall.map((ball) => ball.receivedAt);
    const first = firstSharedBall[0]!;
    const clientSpreadMs = Math.max(...receptionTimes) - Math.min(...receptionTimes);
    const createdAtDelayMs = Math.max(
      ...firstSharedBall.map((ball) => ball.receivedAt - Date.parse(ball.message.created_at)),
    );

    console.log(`Clients: ${clientCount}`);
    console.log(`Shared live balls verified: ${sharedLiveSeqs.length}`);
    console.log(`First shared seq: ${first.message.seq}`);
    console.log(`First-to-last client receipt: ${clientSpreadMs} ms`);
    console.log(`Created-at to latest client receipt: ${createdAtDelayMs} ms`);
    if (clientSpreadMs > 1_000 || createdAtDelayMs > 1_000) {
      throw new Error("The shared ball delivery exceeded the 1 second realtime target.");
    }
  } finally {
    cleaningUp = true;
    await Promise.all(sockets.map((socket) => new Promise<void>((resolve) => {
      if (socket.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      socket.once("close", () => resolve());
      socket.close();
      setTimeout(() => {
        if (socket.readyState !== WebSocket.CLOSED) {
          socket.terminate();
        }
        resolve();
      }, 1_000).unref();
    })));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Realtime load test failed.");
  process.exitCode = 1;
});
