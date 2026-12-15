/**
 * Shared types. Everything under src/core is browser-safe: no Node built-ins.
 */

/** A scripted event the local server streams. `id` is the logical event id the client may use for dedupe. */
export type ScriptEvent =
  | { type: "message-start"; id: string; messageId: string; role?: "assistant" }
  | { type: "delta"; id: string; messageId: string; text: string }
  | { type: "action"; id: string; actionId: string; kind: "increment" }
  | { type: "message-end"; id: string; messageId: string }
  | { type: "done"; id: string };

/** An event as delivered on the wire: the script event plus its SSE sequence number. */
export type WireEvent = ScriptEvent & { seq: number };

export type FaultMode = "none" | "replay" | "terminal";

export interface Fault {
  /** none: healthy stream. replay: cut, then repeat already-sent events on reconnect. terminal: cut and refuse every reconnect. */
  mode: FaultMode;
  /** Number of events sent on the first connection before the cut. */
  cutAfter?: number;
  /**
   * replay mode only: how many already-sent events the server repeats on reconnect.
   * "all" repeats from the first event (server ignores Last-Event-ID).
   * 0 means the server resumes correctly from Last-Event-ID.
   */
  replay?: number | "all";
}

export interface Scenario {
  schemaVersion: 1;
  name: string;
  description?: string;
  events: ScriptEvent[];
  fault: Fault;
  /** Upper bound for one client run, in milliseconds. */
  timeoutMs?: number;
}

export interface ChatMessageView {
  messageId: string;
  text: string;
}

export type ChatStatus = "streaming" | "done" | "error";

/** What a user would see. Both observers (Node and browser) reduce the UI to this shape. */
export interface ChatView {
  messages: ChatMessageView[];
  counter: number;
  loading: boolean;
  status: ChatStatus;
  error?: { message: string; recoverable: boolean };
}

export interface ConnectionLostDecision {
  retry: boolean;
  delayMs: number;
}

/**
 * The part of a chat client that differs between the buggy and fixed variants.
 * The shared transport (transport.ts) drives it.
 */
export interface ClientLogic {
  readonly name: string;
  /** Value sent as Last-Event-ID on reconnect, if any. */
  lastEventId(): string | undefined;
  /** Handle one event. `performAction` triggers the real side effect (an HTTP POST to the local counter). */
  apply(event: WireEvent, performAction: (actionId: string) => Promise<number>): Promise<"applied" | "dropped">;
  /** The connection ended before a `done` event. `attempt` counts reconnects already tried (starting at 1). */
  onConnectionLost(attempt: number): ConnectionLostDecision;
  /** Called when reconnecting is abandoned. */
  onGiveUp(reason: string): void;
  /** Optional: the user pressed Retry after a recoverable error. */
  onRetry?(): void;
  view(): ChatView;
}

export type ClientFactory = () => ClientLogic;

/** Entries of the JSON timeline. `t` is milliseconds since the run started. */
export type TimelineEntry =
  | { t: number; source: "server"; kind: "connection-open"; connection: number; lastEventId: string | null; refused: boolean }
  | { t: number; source: "server"; kind: "event-sent"; connection: number; seq: number; eventId: string; type: ScriptEvent["type"] }
  | { t: number; source: "server"; kind: "cut"; connection: number; afterSeq: number }
  | { t: number; source: "server"; kind: "action-executed"; actionId: string; counter: number }
  | { t: number; source: "client"; kind: "event-received"; seq: number; eventId: string; outcome: "applied" | "dropped" }
  | { t: number; source: "client"; kind: "connection-lost"; attempt: number; retry: boolean; reason: string }
  | { t: number; source: "client"; kind: "gave-up"; reason: string }
  | { t: number; source: "client"; kind: "finished"; status: ChatStatus };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A timeline entry before the recorder stamps its time. */
export type TimelineRecord = DistributiveOmit<TimelineEntry, "t">;
export type ClientTimelineRecord = Extract<TimelineRecord, { source: "client" }>;
