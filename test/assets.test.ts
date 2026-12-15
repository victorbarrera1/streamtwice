import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appRoute, PROJECT_ROOT } from "../src/node/assets.js";
import { startStreamServer, type StreamServer } from "../src/node/server.js";

let server: StreamServer;
beforeAll(async () => {
  if (!existsSync(`${PROJECT_ROOT}dist/browser/chat-page.js`)) throw new Error("Run `npm run build` before `npm test`.");
  server = await startStreamServer({ staticRoutes: [appRoute()] });
});
afterAll(async () => {
  await server?.close();
});

/** Follow every relative import the browser would load, starting from the page scripts. */
async function moduleGraph(entry: string): Promise<string[]> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const res = await fetch(`${server.url}${path}`);
    expect(res.status, path).toBe(200);
    expect(res.headers.get("content-type")).toContain("javascript");
    const source = await res.text();
    for (const m of source.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
      queue.push(new URL(m[1]!, `http://x${path}`).pathname);
    }
  }
  return [...seen];
}

describe("browser assets", () => {
  it("serves both pages and the stylesheet", async () => {
    for (const p of ["/app/chat.html", "/app/index.html", "/app/style.css"]) expect((await fetch(`${server.url}${p}`)).status).toBe(200);
  });

  it("every module the pages import resolves and none is a Node-only module", async () => {
    const graph = [...(await moduleGraph("/app/browser/chat-page.js")), ...(await moduleGraph("/app/browser/compare-page.js"))];
    expect(graph).toContain("/app/core/transport.js");
    expect(graph.every((p) => p.startsWith("/app/core/") || p.startsWith("/app/browser/"))).toBe(true);
  });

  it("does not serve Node modules or traverse paths", async () => {
    expect((await fetch(`${server.url}/app/node/cli.js`)).status).toBe(404);
    expect((await fetch(`${server.url}/app/..%2Fpackage.json`)).status).toBe(404);
  });
});
