import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { encodeSse } from "../core/sse.js";
import type { Scenario, TimelineEntry, TimelineRecord } from "../core/types.js";

export interface RunState {
  id: string;
  scenario: Scenario;
  startedAt: number;
  connections: number;
  counter: number;
  timeline: TimelineEntry[];
}

export interface StaticRoute {
  /** URL path prefix, e.g. "/app/" */
  prefix: string;
  handle(path: string, res: ServerResponse): Promise<boolean>;
}

export interface StreamServerOptions {
  /** Delay between streamed events. 0 keeps tests fast; the visual demo uses a few hundred ms. */
  eventDelayMs?: number;
  host?: string;
  /** Port to listen on; 0 (default) picks a free one. */
  port?: number;
  staticRoutes?: StaticRoute[];
  log?: (line: string) => void;
  /**
   * Pause before a cut drops the connection, so the client can read the events already sent.
   * A browser errors the response body as soon as the connection drops and discards what the
   * page has not read yet, so the browser observer needs a longer pause than Node. Default 15.
   */
  cutGraceMs?: number;
}

export interface StreamServer {
  url: string;
  createRun(scenario: Scenario): RunState;
  getRun(id: string): RunState | undefined;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function writeAsync(res: ServerResponse, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    res.write(chunk, (error) => (error ? reject(error) : resolve()));
  });
}

async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("request body too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Local, loopback-only SSE server with fault injection. Each run gets its own id, event script,
 * connection counter, side-effect counter and timeline.
 */
export async function startStreamServer(options: StreamServerOptions = {}): Promise<StreamServer> {
  const runs = new Map<string, RunState>();
  const eventDelayMs = options.eventDelayMs ?? 0;
  const cutGraceMs = options.cutGraceMs ?? 15;
  const log = options.log ?? (() => undefined);
  const sockets = new Set<import("node:net").Socket>();

  const stamp = (run: RunState, entry: TimelineRecord) =>
    run.timeline.push({ t: Math.round(performance.now() - run.startedAt), ...entry } as TimelineEntry);

  async function handleStream(run: RunState, req: IncomingMessage, res: ServerResponse) {
    run.connections += 1;
    const connection = run.connections;
    const header = req.headers["last-event-id"];
    const lastEventId = typeof header === "string" ? header : null;
    const { fault, events } = run.scenario;
    const refused = fault.mode === "terminal" && connection > 1;
    stamp(run, { source: "server", kind: "connection-open", connection, lastEventId, refused });
    if (refused) {
      res.writeHead(503, { "content-type": "text/plain" }).end("stream unavailable");
      return;
    }

    let start = 0;
    let end = events.length;
    let cut = false;
    if (connection === 1 && fault.mode !== "none") {
      end = Math.min(fault.cutAfter ?? events.length, events.length);
      cut = end < events.length;
    } else if (connection > 1 && fault.mode === "replay") {
      const cursor = lastEventId !== null && /^\d+$/.test(lastEventId) ? Math.min(Number(lastEventId), events.length) : 0;
      start = fault.replay === "all" || fault.replay === undefined ? 0 : Math.max(0, cursor - fault.replay);
    } else if (connection > 1 && fault.mode === "none") {
      // A healthy server resumes from Last-Event-ID if a client reconnects anyway.
      start = lastEventId !== null && /^\d+$/.test(lastEventId) ? Math.min(Number(lastEventId), events.length) : 0;
    }

    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
    });
    res.flushHeaders();
    try {
      for (let index = start; index < end; index += 1) {
        if (eventDelayMs > 0) await sleep(eventDelayMs);
        const event = events[index]!;
        await writeAsync(res, encodeSse({ ...event, seq: index + 1 }));
        stamp(run, { source: "server", kind: "event-sent", connection, seq: index + 1, eventId: event.id, type: event.type });
      }
    } catch (error) {
      log(`stream write failed: ${String(error)}`);
      return;
    }
    if (cut) {
      // Give the client a moment to read the bytes already sent, then drop the TCP connection.
      await sleep(cutGraceMs);
      stamp(run, { source: "server", kind: "cut", connection, afterSeq: end });
      res.socket?.destroy();
      return;
    }
    res.end();
  }

  async function handleAction(run: RunState, req: IncomingMessage, res: ServerResponse) {
    let actionId = "";
    try {
      const body = JSON.parse(await readBody(req)) as { actionId?: unknown };
      if (typeof body.actionId !== "string" || body.actionId.length === 0) throw new Error("actionId missing");
      actionId = body.actionId;
    } catch (error) {
      res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: String(error) }));
      return;
    }
    // Deliberately not idempotent: this is the side effect a duplicated action would repeat.
    run.counter += 1;
    stamp(run, { source: "server", kind: "action-executed", actionId, counter: run.counter });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ counter: run.counter }));
  }

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const run = runs.get(url.searchParams.get("run") ?? "");
    const route = async () => {
      if (url.pathname === "/stream" && req.method === "GET") {
        if (!run) return void res.writeHead(404).end("unknown run");
        return handleStream(run, req, res);
      }
      if (url.pathname === "/actions/increment" && req.method === "POST") {
        if (!run) return void res.writeHead(404).end("unknown run");
        return handleAction(run, req, res);
      }
      if (url.pathname === "/counter" && req.method === "GET") {
        if (!run) return void res.writeHead(404).end("unknown run");
        return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ counter: run.counter }));
      }
      for (const staticRoute of options.staticRoutes ?? []) {
        if (url.pathname.startsWith(staticRoute.prefix) && (await staticRoute.handle(url.pathname, res))) return;
      }
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    };
    route().catch((error) => {
      log(`request failed: ${String(error)}`);
      if (!res.headersSent) res.writeHead(500).end("internal error");
      else res.destroy();
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, options.host ?? "127.0.0.1", () => resolve());
  });
  const { port, address } = server.address() as AddressInfo;
  const url = `http://${address}:${port}`;
  log(`stream server listening on ${url}`);

  return {
    url,
    createRun(scenario) {
      const run: RunState = { id: randomUUID(), scenario, startedAt: performance.now(), connections: 0, counter: 0, timeline: [] };
      runs.set(run.id, run);
      return run;
    },
    getRun: (runId) => runs.get(runId),
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
