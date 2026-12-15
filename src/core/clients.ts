import type { ChatView, ClientFactory, ClientLogic, ConnectionLostDecision, WireEvent } from "./types.js";

const MAX_RECONNECTS = 3;
const RETRY_DELAY_MS = 25;

function emptyView(): ChatView {
  return { messages: [], counter: 0, loading: true, status: "streaming" };
}

function cloneView(view: ChatView): ChatView {
  return {
    ...view,
    messages: view.messages.map((m) => ({ ...m })),
    ...(view.error ? { error: { ...view.error } } : {}),
  };
}

/**
 * Buggy client: appends everything it receives. A replayed `message-start` adds a second bubble,
 * a replayed delta is appended again, a replayed action runs twice, and when it stops
 * reconnecting it never clears the loading indicator.
 */
export const createBuggyClient: ClientFactory = () => {
  const view = emptyView();
  let lastSeq: number | undefined;
  const logic: ClientLogic = {
    name: "buggy",
    lastEventId: () => (lastSeq === undefined ? undefined : String(lastSeq)),
    async apply(event: WireEvent, performAction) {
      lastSeq = event.seq;
      switch (event.type) {
        case "message-start":
          view.messages.push({ messageId: event.messageId, text: "" });
          break;
        case "delta": {
          const target = view.messages.find((m) => m.messageId === event.messageId);
          if (target) target.text += event.text;
          break;
        }
        case "action":
          view.counter = await performAction(event.actionId);
          break;
        case "message-end":
          break;
        case "done":
          view.loading = false;
          view.status = "done";
          break;
      }
      return "applied";
    },
    onConnectionLost: (attempt): ConnectionLostDecision => ({ retry: attempt <= MAX_RECONNECTS, delayMs: RETRY_DELAY_MS }),
    onGiveUp() {
      // Bug kept on purpose: the spinner keeps spinning and no error is shown.
    },
    view: () => cloneView(view),
  };
  return logic;
};

/**
 * Fixed client: remembers every event id it applied, treats `message-start` as an upsert,
 * runs each actionId at most once, and turns a final disconnect into a recoverable error.
 * Two events with identical text but different ids are both kept.
 */
export const createFixedClient: ClientFactory = () => {
  const view = emptyView();
  let lastSeq: number | undefined;
  const seenEvents = new Set<string>();
  const appliedActions = new Set<string>();
  const logic: ClientLogic = {
    name: "fixed",
    lastEventId: () => (lastSeq === undefined ? undefined : String(lastSeq)),
    async apply(event: WireEvent, performAction) {
      if (seenEvents.has(event.id)) return "dropped";
      seenEvents.add(event.id);
      lastSeq = Math.max(lastSeq ?? 0, event.seq);
      switch (event.type) {
        case "message-start":
          if (view.messages.some((m) => m.messageId === event.messageId)) return "dropped";
          view.messages.push({ messageId: event.messageId, text: "" });
          break;
        case "delta": {
          const target = view.messages.find((m) => m.messageId === event.messageId);
          if (!target) return "dropped";
          target.text += event.text;
          break;
        }
        case "action":
          if (appliedActions.has(event.actionId)) return "dropped";
          appliedActions.add(event.actionId);
          view.counter = await performAction(event.actionId);
          break;
        case "message-end":
          break;
        case "done":
          view.loading = false;
          view.status = "done";
          delete view.error;
          break;
      }
      return "applied";
    },
    onConnectionLost: (attempt): ConnectionLostDecision => ({
      retry: attempt <= MAX_RECONNECTS,
      delayMs: RETRY_DELAY_MS * attempt,
    }),
    onGiveUp(reason) {
      view.loading = false;
      view.status = "error";
      view.error = { message: `Connection lost (${reason}). Retry to load the rest of the answer.`, recoverable: true };
    },
    onRetry() {
      view.loading = true;
      view.status = "streaming";
      delete view.error;
    },
    view: () => cloneView(view),
  };
  return logic;
};

/**
 * A tempting but wrong fix: it drops a delta whose text equals the previous delta of the same
 * message. It hides the "HolaHola" replay, but it also eats legitimate repeated chunks
 * such as "ja" + "ja". StreamTwice should flag it.
 */
export const createTextDedupeClient: ClientFactory = () => {
  const view = emptyView();
  let lastSeq: number | undefined;
  const lastDelta = new Map<string, string>();
  const appliedActions = new Set<string>();
  const logic: ClientLogic = {
    name: "text-dedupe",
    lastEventId: () => (lastSeq === undefined ? undefined : String(lastSeq)),
    async apply(event: WireEvent, performAction) {
      lastSeq = event.seq;
      switch (event.type) {
        case "message-start":
          if (view.messages.some((m) => m.messageId === event.messageId)) return "dropped";
          view.messages.push({ messageId: event.messageId, text: "" });
          break;
        case "delta": {
          if (lastDelta.get(event.messageId) === event.text) return "dropped";
          const target = view.messages.find((m) => m.messageId === event.messageId);
          if (!target) return "dropped";
          target.text += event.text;
          lastDelta.set(event.messageId, event.text);
          break;
        }
        case "action":
          if (appliedActions.has(event.actionId)) return "dropped";
          appliedActions.add(event.actionId);
          view.counter = await performAction(event.actionId);
          break;
        case "message-end":
          break;
        case "done":
          view.loading = false;
          view.status = "done";
          break;
      }
      return "applied";
    },
    onConnectionLost: (attempt): ConnectionLostDecision => ({ retry: attempt <= MAX_RECONNECTS, delayMs: RETRY_DELAY_MS }),
    onGiveUp(reason) {
      view.loading = false;
      view.status = "error";
      view.error = { message: `Connection lost (${reason}).`, recoverable: true };
    },
    view: () => cloneView(view),
  };
  return logic;
};

export const BUILTIN_CLIENTS: Record<string, ClientFactory> = {
  buggy: createBuggyClient,
  fixed: createFixedClient,
  "text-dedupe": createTextDedupeClient,
};

export type BuiltinClientName = "buggy" | "fixed" | "text-dedupe";
export const BUILTIN_CLIENT_NAMES = Object.keys(BUILTIN_CLIENTS) as BuiltinClientName[];
