import { describe, expect, it } from "vitest";
import { SseParser, encodeSse, frameToEvent } from "../src/core/sse.js";
import type { WireEvent } from "../src/core/types.js";

describe("SSE encoding and parsing", () => {
  const ev: WireEvent = { seq: 2, type: "delta", id: "e2", messageId: "m1", text: "Hola\nmundo" };

  it("round-trips an event, including text with newlines", () => {
    const parser = new SseParser();
    const frames = parser.push(encodeSse(ev));
    expect(frames).toHaveLength(1);
    expect(frameToEvent(frames[0]!)).toEqual(ev);
  });

  it("handles frames split across arbitrary chunk boundaries", () => {
    const text = encodeSse(ev) + encodeSse({ ...ev, seq: 3, id: "e3", text: "!" });
    const parser = new SseParser();
    const frames = [];
    for (const ch of text) frames.push(...parser.push(ch));
    expect(frames.map((f) => f.id)).toEqual(["2", "3"]);
  });

  it("accepts CRLF line endings and ignores comments", () => {
    const parser = new SseParser();
    const frames = parser.push(': keep-alive\r\nid: 7\r\nevent: done\r\ndata: {"type":"done","id":"x"}\r\n\r\n');
    expect(frames).toEqual([{ id: "7", event: "done", data: '{"type":"done","id":"x"}' }]);
  });

  it("rejects a frame without a numeric id", () => {
    expect(() => frameToEvent({ data: '{"type":"done","id":"x"}' })).toThrow(/numeric id/);
  });
});
