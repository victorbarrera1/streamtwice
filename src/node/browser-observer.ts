import type { Browser } from "playwright";
import type { ChatView, ClientTimelineRecord } from "../core/types.js";
import type { Observer } from "./observers.js";

export class BrowserUnavailableError extends Error {
  override readonly name = "BrowserUnavailableError";
}

/**
 * Opens the real chat page in headless Chromium (Playwright) and reads what a user would see:
 * the visible text of each message, the action counter, the loading indicator and the error banner.
 * The server must be started with the /app/ route (see assets.ts).
 */
export async function createBrowserObserver(): Promise<Observer> {
  let browser: Browser;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new BrowserUnavailableError(
      `Chromium is not available for the browser observer (${detail}). Install it with \`npx playwright install chromium\`, or use --observer node.`,
    );
  }
  return {
    name: "browser",
    async observe({ server, run, client, timeoutMs, record }) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const url = `${server.url}/app/chat.html?run=${encodeURIComponent(run.id)}&client=${encodeURIComponent(client)}`;
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
        let settled = true;
        try {
          await page.waitForSelector('body[data-settled="true"]', { state: "attached", timeout: timeoutMs });
        } catch {
          settled = false;
        }
        const pageError = await page.evaluate(() => document.body.dataset.error ?? null);
        if (pageError) throw new Error(`chat page failed: ${pageError}`);
        const view: ChatView = await page.evaluate(() => {
          const chat = document.querySelector('[data-testid="chat"]');
          const messages = Array.from(document.querySelectorAll('[data-testid="message"]')).map((el) => ({
            messageId: el.getAttribute("data-message-id") ?? "",
            text: el.textContent ?? "",
          }));
          const errorEl = document.querySelector('[data-testid="error"]');
          const status = (chat?.getAttribute("data-status") ?? "streaming") as ChatView["status"];
          const result: ChatView = {
            messages,
            counter: Number(document.querySelector('[data-testid="counter"]')?.textContent ?? "NaN"),
            loading: document.querySelector('[data-testid="loading"]') !== null,
            status,
          };
          if (errorEl) {
            result.error = {
              message: errorEl.textContent ?? "",
              recoverable: errorEl.querySelector('[data-testid="retry"]') !== null,
            };
          }
          return result;
        });
        const entries = await page.evaluate(
          () =>
            (window as unknown as { __streamtwice?: { timeline: { entry: unknown; epochMs: number }[] } }).__streamtwice
              ?.timeline ?? [],
        );
        const runEpoch = performance.timeOrigin + run.startedAt;
        for (const { entry, epochMs } of entries) {
          record(entry as ClientTimelineRecord, Math.max(0, Math.round(epochMs - runEpoch)));
        }
        return { view, settled };
      } finally {
        await context.close();
      }
    },
    close: () => browser.close(),
  };
}
