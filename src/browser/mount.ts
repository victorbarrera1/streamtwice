import { BUILTIN_CLIENTS } from "../core/clients.js";
import { renderChatHtml } from "../core/render.js";
import { runChat } from "../core/transport.js";
import type { ClientTimelineRecord } from "../core/types.js";

/** The few DOM features the page needs. Kept minimal so it can be exercised in Node tests. */
export interface MountTarget {
  innerHTML: string;
  addEventListener(type: "click", listener: (event: { target: unknown }) => void): void;
}

export interface MountOptions {
  root: MountTarget;
  baseUrl: string;
  runId: string;
  client: string;
  title?: string;
  fetchImpl?: typeof fetch;
  /** Called once each time a run of the chat ends (done or gave up). */
  onSettled?: () => void;
  /** Receives client timeline entries with an absolute timestamp (ms since epoch). */
  onRecord?: (entry: ClientTimelineRecord, epochMs: number) => void;
}

function isRetryButton(target: unknown): boolean {
  const el = target as { getAttribute?: (name: string) => string | null } | null;
  return typeof el?.getAttribute === "function" && el.getAttribute("data-testid") === "retry";
}

/** Mount one chat panel: stream from the local server and re-render on every update. */
export function mountChat(options: MountOptions): Promise<void> {
  const factory = BUILTIN_CLIENTS[options.client];
  if (!factory) {
    options.root.innerHTML = `<p role="alert">Unknown client</p>`;
    return Promise.reject(new Error(`Unknown client "${options.client}"`));
  }
  const logic = factory();
  const title = options.title ?? logic.name;
  const q = `run=${encodeURIComponent(options.runId)}`;
  const start = () =>
    runChat({
      streamUrl: `${options.baseUrl}/stream?${q}`,
      actionUrl: `${options.baseUrl}/actions/increment?${q}`,
      logic,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      onUpdate: (l) => {
        options.root.innerHTML = renderChatHtml(l.view(), title);
      },
      record: (entry) => options.onRecord?.(entry, Date.now()),
    }).then(() => options.onSettled?.());

  options.root.addEventListener("click", (event) => {
    if (!isRetryButton(event.target) || !logic.onRetry) return;
    logic.onRetry();
    options.root.innerHTML = renderChatHtml(logic.view(), title);
    void start();
  });
  return start();
}
