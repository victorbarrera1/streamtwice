import type { ChatView } from "./types.js";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Render a chat view as HTML. The browser page uses this function, and the Playwright
 * observer reads the result back through the data-testid attributes.
 */
export function renderChatHtml(view: ChatView, title: string): string {
  const messages = view.messages
    .map(
      (m) =>
        `<div class="msg" data-testid="message" data-message-id="${escapeHtml(m.messageId)}">${escapeHtml(m.text)}</div>`,
    )
    .join("");
  const loading = view.loading ? `<div class="loading" data-testid="loading" aria-live="polite">Generating…</div>` : "";
  const error = view.error
    ? `<div class="error" role="alert" data-testid="error">${escapeHtml(view.error.message)}${
        view.error.recoverable ? ` <button type="button" data-testid="retry">Retry</button>` : ""
      }</div>`
    : "";
  return (
    `<section class="chat" data-testid="chat" data-status="${view.status}" data-loading="${String(view.loading)}">` +
    `<header><h2>${escapeHtml(title)}</h2><span class="counter">Actions run: <strong data-testid="counter">${view.counter}</strong></span></header>` +
    `<div class="messages">${messages}</div>${loading}${error}</section>`
  );
}
