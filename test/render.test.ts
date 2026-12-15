import { describe, expect, it } from "vitest";
import { renderChatHtml } from "../src/core/render.js";

describe("renderChatHtml", () => {
  it("escapes text and exposes test ids", () => {
    const html = renderChatHtml(
      { messages: [{ messageId: "m1", text: "<b>Hola</b>" }], counter: 1, loading: true, status: "streaming" },
      "Fixed",
    );
    expect(html).toContain("&lt;b&gt;Hola&lt;/b&gt;");
    expect(html).toContain('data-testid="loading"');
    expect(html).toContain('data-testid="counter">1<');
  });

  it("shows a retry button only for recoverable errors", () => {
    const view = { messages: [], counter: 0, loading: false, status: "error" as const };
    expect(renderChatHtml({ ...view, error: { message: "x", recoverable: true } }, "a")).toContain('data-testid="retry"');
    expect(renderChatHtml({ ...view, error: { message: "x", recoverable: false } }, "a")).not.toContain("retry");
  });
});
