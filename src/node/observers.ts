import { BUILTIN_CLIENTS } from "../core/clients.js";
import { runChat } from "../core/transport.js";
import type { ChatView, ClientTimelineRecord } from "../core/types.js";
import type { RunState, StreamServer } from "./server.js";

export interface Observation {
  view: ChatView;
  /** True when the client reached a final state (done, or gave up) before the deadline. */
  settled: boolean;
}

export interface ObserveRequest {
  server: StreamServer;
  run: RunState;
  client: string;
  timeoutMs: number;
  /** Append a client entry to the run timeline. `t` (ms since run start) defaults to now. */
  record: (entry: ClientTimelineRecord, t?: number) => void;
}

export interface Observer {
  readonly name: "node" | "browser";
  observe(request: ObserveRequest): Promise<Observation>;
  close(): Promise<void>;
}

export function streamUrls(server: StreamServer, run: RunState) {
  const q = `run=${encodeURIComponent(run.id)}`;
  return { streamUrl: `${server.url}/stream?${q}`, actionUrl: `${server.url}/actions/increment?${q}` };
}

/** Runs the client logic in this Node process against the real local HTTP server. No browser needed. */
export function createNodeObserver(): Observer {
  return {
    name: "node",
    async observe({ server, run, client, timeoutMs, record }) {
      const factory = BUILTIN_CLIENTS[client];
      if (!factory) throw new Error(`Unknown client "${client}"`);
      const logic = factory();
      const controller = new AbortController();
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      const chat = runChat({ ...streamUrls(server, run), logic, signal: controller.signal, record }).then(() => {
        settled = true;
      });
      await Promise.race([chat, deadline]);
      clearTimeout(timer);
      controller.abort();
      await chat.catch(() => undefined);
      return { view: logic.view(), settled };
    },
    close: async () => undefined,
  };
}
