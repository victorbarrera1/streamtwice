import { SseParser, frameToEvent } from "./sse.js";
import type { ClientLogic, TimelineEntry } from "./types.js";

type ClientEntry = Extract<TimelineEntry, { source: "client" }>;
export type ClientRecord = ClientEntry extends infer E ? (E extends { t: number } ? Omit<E, "t"> : never) : never;

export interface TransportOptions {
  /** Absolute URL of the SSE endpoint. */
  streamUrl: string;
  /** Absolute URL of the counter endpoint (POST). */
  actionUrl: string;
  logic: ClientLogic;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onUpdate?: (logic: ClientLogic) => void;
  record?: (entry: ClientRecord) => void;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Shared transport used by every client variant, in Node and in the browser page.
 * It reads the SSE stream with fetch, reconnects with Last-Event-ID when the stream ends
 * early, and lets the ClientLogic decide what to do with each event.
 */
export async function runChat(options: TransportOptions): Promise<void> {
  const { logic, signal } = options;
  const doFetch = options.fetchImpl ?? fetch;
  const record = options.record ?? (() => undefined);
  const update = () => options.onUpdate?.(logic);

  const performAction = async (actionId: string): Promise<number> => {
    const res = await doFetch(options.actionUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actionId }),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) throw new Error(`action endpoint answered HTTP ${res.status}`);
    const body = (await res.json()) as { counter: number };
    return body.counter;
  };

  let attempt = 0;
  update();
  for (;;) {
    let reason = "stream ended before the done event";
    try {
      const headers: Record<string, string> = { accept: "text/event-stream" };
      const lastId = logic.lastEventId();
      if (lastId !== undefined) headers["last-event-id"] = lastId;
      const res = await doFetch(options.streamUrl, { headers, ...(signal ? { signal } : {}) });
      if (!res.ok || !res.body) throw new Error(`stream endpoint answered HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const parser = new SseParser();
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const frame of parser.push(decoder.decode(value, { stream: true }))) {
          const event = frameToEvent(frame);
          const outcome = await logic.apply(event, performAction);
          record({ source: "client", kind: "event-received", seq: event.seq, eventId: event.id, outcome });
          update();
          if (event.type === "done") finished = true;
        }
      }
      if (finished) {
        await reader.cancel().catch(() => undefined);
        record({ source: "client", kind: "finished", status: logic.view().status });
        update();
        return;
      }
    } catch (error) {
      if (signal?.aborted) return;
      reason = error instanceof Error ? error.message : String(error);
    }
    if (signal?.aborted) return;
    attempt += 1;
    const decision = logic.onConnectionLost(attempt);
    record({ source: "client", kind: "connection-lost", attempt, retry: decision.retry, reason });
    if (!decision.retry) {
      logic.onGiveUp(reason);
      record({ source: "client", kind: "gave-up", reason });
      record({ source: "client", kind: "finished", status: logic.view().status });
      update();
      return;
    }
    await sleep(decision.delayMs, signal);
  }
}
