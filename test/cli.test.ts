import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EXIT, main } from "../src/node/cli.js";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "streamtwice-cli-"));
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

async function run(args: string[]) {
  const lines: string[] = [];
  const code = await main(args, (s) => lines.push(s));
  return { code, out: lines.join("\n") };
}

describe("streamtwice CLI", () => {
  it("the spec command exits 1 and names the duplication", async () => {
    const { code, out } = await run(["run", "--scenario", "reconnect", "--cut-after", "2"]);
    expect(code).toBe(EXIT.fail);
    expect(out).toContain('✗ FAIL  buggy: "HolaHola mundo\\n"');
    expect(out).toContain('✓ PASS  fixed: "Hola mundo"');
  });

  it("exits 0 when every chosen client passes", async () => {
    const { code } = await run(["run", "--scenario", "reconnect", "--cut-after", "2", "--client", "fixed"]);
    expect(code).toBe(EXIT.pass);
  });

  it("prints versioned JSON and writes the timeline and the report", async () => {
    const timeline = join(dir, "timeline.json");
    const report = join(dir, "report.md");
    const { code, out } = await run([
      "run", "--scenario", "action-replay", "--format", "json", "--timeline", timeline, "--report", report, "--minimize",
    ]);
    expect(code).toBe(EXIT.fail);
    const json = JSON.parse(out);
    expect(json.schemaVersion).toBe(1);
    expect(json.results.map((r: { serverCounter: number }) => r.serverCounter)).toEqual([2, 1]);
    expect(json.minimized[0].client).toBe("buggy");
    const tl = JSON.parse(await readFile(timeline, "utf8"));
    expect(Object.keys(tl.timeline)).toEqual(["buggy", "fixed"]);
    expect(tl.timeline.fixed.some((e: { kind: string }) => e.kind === "connection-lost")).toBe(true);
    const md = await readFile(report, "utf8");
    expect(md).toContain("# StreamTwice report: action-replay");
    expect(md).toContain("Shortest verified reproduction (buggy)");
  });

  it("runs a scenario file", async () => {
    const file = join(dir, "custom.json");
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        name: "custom",
        events: [
          { type: "message-start", id: "a", messageId: "m" },
          { type: "delta", id: "b", messageId: "m", text: "Hi" },
          { type: "done", id: "c" },
        ],
        fault: { mode: "replay", cutAfter: 2, replay: "all" },
      }),
    );
    const { code, out } = await run(["run", "--config", file, "--client", "all"]);
    expect(code).toBe(EXIT.fail);
    expect(out).toContain('✓ PASS  fixed: "Hi"');
  });

  it("reports usage errors with exit 2", async () => {
    expect((await run(["run", "--scenario", "nope"])).code).toBe(EXIT.usage);
    expect((await run(["run", "--cut-after", "x"])).code).toBe(EXIT.usage);
    expect((await run(["run", "--client", "other"])).code).toBe(EXIT.usage);
    expect((await run(["run", "--unknown"])).code).toBe(EXIT.usage);
    expect((await run(["run", "--config", join(dir, "missing.json")])).code).toBe(EXIT.usage);
    expect((await run(["fly"])).code).toBe(EXIT.usage);
    expect((await run([])).code).toBe(EXIT.usage);
  });

  it("lists scenarios, prints help, version and schema", async () => {
    const list = await run(["list", "--format", "json"]);
    expect(JSON.parse(list.out).scenarios).toHaveLength(7);
    expect((await run(["--help"])).out).toContain("Exit codes:");
    expect((await run(["--version"])).out).toBe("0.1.1");
    expect(JSON.parse((await run(["schema"])).out).type).toBe("object");
  });
});
