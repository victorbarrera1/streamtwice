import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SseParser, frameToEvent } from "../src/core/sse.js";
import { builtinScenario } from "../src/node/scenarios.js";
import { startStreamServer, type StreamServer } from "../src/node/server.js";

let server: StreamServer;
beforeAll(async () => {
  server = await startStreamServer();
});
afterAll(async () => {
  await server.close();
});

async function readStream(url: string, lastEventId?: string): Promise<{ seqs: number[]; error?: string; status: number }> {
  const res = await fetch(url, { headers: lastEventId ? { "last-event-id": lastEventId } : {} });
  if (!res.ok || !res.body) return { seqs: [], status: res.status };
  const reader = res.body.getReader();
  const parser = new SseParser();
  const decoder = new TextDecoder();
  const seqs: number[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const frame of parser.push(decoder.decode(value, { stream: true }))) seqs.push(frameToEvent(frame).seq);
    }
  } catch (error) {
    return { seqs, error: String(error), status: res.status };
  }
  return { seqs, status: res.status };
}

describe("local stream server", () => {
  it("cuts the first connection and replays everything on reconnect", async () => {
    const run = server.createRun(builtinScenario("reconnect"));
    const url = `${server.url}/stream?run=${run.id}`;
    const first = await readStream(url);
    expect(first.seqs).toEqual([1, 2]);
    const second = await readStream(url, "2");
    expect(second.seqs).toEqual([1, 2, 3, 4, 5, 6]);
    expect(run.timeline.filter((e) => e.kind === "cut")).toHaveLength(1);
  });

  it("resumes after Last-Event-ID when replay is 0", async () => {
    const run = server.createRun(builtinScenario("resume"));
    const url = `${server.url}/stream?run=${run.id}`;
    await readStream(url);
    expect((await readStream(url, "2")).seqs).toEqual([3, 4, 5, 6]);
  });

  it("refuses every reconnect in terminal mode", async () => {
    const run = server.createRun(builtinScenario("terminal"));
    const url = `${server.url}/stream?run=${run.id}`;
    expect((await readStream(url)).seqs).toEqual([1, 2]);
    expect((await readStream(url, "2")).status).toBe(503);
  });

  it("counts every POST to the action endpoint (not idempotent on purpose)", async () => {
    const run = server.createRun(builtinScenario("healthy"));
    const post = () =>
      fetch(`${server.url}/actions/increment?run=${run.id}`, { method: "POST", body: JSON.stringify({ actionId: "a" }) }).then(
        (r) => r.json() as Promise<{ counter: number }>,
      );
    expect((await post()).counter).toBe(1);
    expect((await post()).counter).toBe(2);
    const bad = await fetch(`${server.url}/actions/increment?run=${run.id}`, { method: "POST", body: "{}" });
    expect(bad.status).toBe(400);
  });

  it("answers 404 for unknown runs and paths", async () => {
    expect((await fetch(`${server.url}/stream?run=missing`)).status).toBe(404);
    expect((await fetch(`${server.url}/nothing`)).status).toBe(404);
  });
});
