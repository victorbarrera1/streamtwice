import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mountChat, type MountTarget } from "../src/browser/mount.js";
import { builtinScenario } from "../src/node/scenarios.js";
import { startStreamServer, type StreamServer } from "../src/node/server.js";

let server: StreamServer;
beforeAll(async () => {
  server = await startStreamServer();
});
afterAll(async () => {
  await server.close();
});

function fakeRoot() {
  const listeners: ((e: { target: unknown }) => void)[] = [];
  const root: MountTarget & { click(testId: string): void } = {
    innerHTML: "",
    addEventListener: (_type, listener) => listeners.push(listener),
    click: (testId) => listeners.forEach((l) => l({ target: { getAttribute: () => testId } })),
  };
  return root;
}

describe("browser page logic (mountChat) against the real server, without a browser", () => {
  it("renders the fixed client's final HTML", async () => {
    const run = server.createRun(builtinScenario("reconnect"));
    const root = fakeRoot();
    let settled = 0;
    await mountChat({ root, baseUrl: server.url, runId: run.id, client: "fixed", onSettled: () => (settled += 1) });
    expect(settled).toBe(1);
    expect(root.innerHTML).toContain('data-status="done"');
    expect(root.innerHTML.match(/data-testid="message"/g)).toHaveLength(1);
    expect(root.innerHTML).toContain(">Hola mundo</div>");
  });

  it("retry after a terminal cut reconnects again and fails again", async () => {
    const run = server.createRun(builtinScenario("terminal"));
    const root = fakeRoot();
    let settled = 0;
    await mountChat({ root, baseUrl: server.url, runId: run.id, client: "fixed", onSettled: () => (settled += 1) });
    expect(root.innerHTML).toContain('data-testid="retry"');
    const before = run.connections;
    root.click("retry");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(run.connections).toBeGreaterThan(before);
    expect(settled).toBe(2);
    expect(root.innerHTML).toContain('data-status="error"');
  });

  it("rejects an unknown client", async () => {
    const root = fakeRoot();
    await expect(mountChat({ root, baseUrl: server.url, runId: "x", client: "nope" })).rejects.toThrow(/Unknown client/);
  });
});
