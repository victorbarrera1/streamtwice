import type { WireEvent } from "./types.js";

/** Serialize one event as an SSE frame. The SSE `id` field carries the sequence number. */
export function encodeSse(event: WireEvent): string {
  const { seq, ...rest } = event;
  // JSON.stringify never emits raw newlines, so a single `data:` line is safe.
  return `id: ${seq}\nevent: ${event.type}\ndata: ${JSON.stringify(rest)}\n\n`;
}

export interface SseFrame {
  id?: string;
  event?: string;
  data: string;
}

/**
 * Incremental SSE parser (subset of the WHATWG algorithm: id, event, data, comments).
 * Feed decoded text chunks; complete frames are returned as they close.
 */
export class SseParser {
  private buffer = "";
  private data: string[] = [];
  private id: string | undefined;
  private event: string | undefined;

  push(chunk: string): SseFrame[] {
    this.buffer += chunk;
    const frames: SseFrame[] = [];
    let newline: number;
    while ((newline = this.nextLineEnd()) >= 0) {
      let line = this.buffer.slice(0, newline);
      const skip = this.buffer[newline] === "\r" && this.buffer[newline + 1] === "\n" ? 2 : 1;
      this.buffer = this.buffer.slice(newline + skip);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line === "") {
        if (this.data.length > 0) {
          const frame: SseFrame = { data: this.data.join("\n") };
          if (this.id !== undefined) frame.id = this.id;
          if (this.event !== undefined) frame.event = this.event;
          frames.push(frame);
        }
        this.data = [];
        this.event = undefined;
        this.id = undefined;
        continue;
      }
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "data") this.data.push(value);
      else if (field === "id") this.id = value;
      else if (field === "event") this.event = value;
    }
    return frames;
  }

  private nextLineEnd(): number {
    const n = this.buffer.indexOf("\n");
    const r = this.buffer.indexOf("\r");
    if (n === -1) return r === -1 || r === this.buffer.length - 1 ? -1 : r;
    if (r === -1) return n;
    return Math.min(n, r);
  }
}

/** Convert a parsed frame back into a wire event. Throws on malformed frames. */
export function frameToEvent(frame: SseFrame): WireEvent {
  const seq = Number(frame.id);
  if (!Number.isInteger(seq) || seq < 1) throw new Error(`SSE frame without a valid numeric id: ${String(frame.id)}`);
  const parsed = JSON.parse(frame.data) as Record<string, unknown>;
  if (typeof parsed.type !== "string" || typeof parsed.id !== "string") {
    throw new Error("SSE frame data must contain string fields `type` and `id`");
  }
  return { ...(parsed as unknown as WireEvent), seq };
}
