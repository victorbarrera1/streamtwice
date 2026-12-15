import { CHECK_LABELS, visibleText } from "../core/expect.js";
import type { Scenario } from "../core/types.js";
import type { CaseResult } from "./engine.js";
import type { Minimized } from "./minimize.js";

const quote = (value: unknown) => (typeof value === "string" ? JSON.stringify(value) : String(value));

export function describeFault(scenario: Scenario): string {
  const { fault } = scenario;
  if (fault.mode === "none") return "no network fault";
  if (fault.mode === "terminal") return `cut after event ${fault.cutAfter}, every reconnect refused`;
  const replay =
    fault.replay === "all" || fault.replay === undefined
      ? "server repeats everything"
      : fault.replay === 0
        ? "server resumes from Last-Event-ID"
        : `server repeats ${fault.replay} event(s) before Last-Event-ID`;
  return `cut after event ${fault.cutAfter}, ${replay}`;
}

export function formatHuman(result: CaseResult, minimized: Minimized[] = [], color = false): string {
  const paint = (code: number, text: string) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  const lines: string[] = [];
  const e = result.expected;
  lines.push(
    `StreamTwice ${result.version} · scenario "${result.scenario.name}" (${describeFault(result.scenario)}) · observer ${result.observer}`,
  );
  lines.push(
    `Expected: ${quote(visibleText(e.messages))} · ${e.messages.length} message(s) · ${e.counter} action(s) · status ${e.status}`,
  );
  lines.push("");
  for (const r of result.results) {
    const mark = r.verdict === "pass" ? paint(32, "✓ PASS") : r.verdict === "fail" ? paint(31, "✗ FAIL") : paint(33, "? INCONCLUSIVE");
    if (!r.view) {
      lines.push(`${mark}  ${r.client}: ${r.error ?? "no observation"}`);
      continue;
    }
    lines.push(
      `${mark}  ${r.client}: ${quote(visibleText(r.view.messages))} · ${r.view.messages.length} message(s) · counter ${r.view.counter} (server ${r.serverCounter}) · loading ${r.view.loading} · ${r.connections} connection(s)`,
    );
    for (const c of r.checks.filter((check) => !check.pass)) {
      lines.push(`        ${CHECK_LABELS[c.id]}: expected ${quote(c.expected)}, got ${quote(c.actual)}`);
    }
    if (!r.settled) lines.push(`        The client did not settle within ${result.scenario.timeoutMs ?? 5000} ms.`);
  }
  for (const m of minimized) {
    lines.push("");
    lines.push(
      `Shortest verified reproduction for ${m.client}: ${m.minimalEvents} of ${m.originalEvents} events, cut after ${m.scenario.fault.cutAfter ?? "-"} (${m.runs} runs, check "${m.check}")`,
    );
    for (const ev of m.scenario.events) lines.push(`        ${JSON.stringify(ev)}`);
  }
  const failed = result.results.filter((r) => r.verdict === "fail").length;
  lines.push("");
  lines.push(
    `Result: ${result.verdict.toUpperCase()}${failed ? ` (${failed} of ${result.results.length} client(s) failed)` : ""}`,
  );
  return lines.join("\n");
}

export function formatMarkdown(result: CaseResult, minimized: Minimized[] = []): string {
  const out: string[] = [];
  out.push(`# StreamTwice report: ${result.scenario.name}`);
  out.push("");
  out.push(`- Fault: ${describeFault(result.scenario)}`);
  out.push(`- Observer: ${result.observer}`);
  out.push(`- Expected text: ${quote(visibleText(result.expected.messages))}`);
  out.push(`- Overall verdict: **${result.verdict}**`);
  out.push("");
  out.push("| Client | Verdict | Visible text | Messages | Counter (UI / server) | Loading | Connections |");
  out.push("|---|---|---|---|---|---|---|");
  for (const r of result.results) {
    const v = r.view;
    out.push(
      `| ${r.client} | ${r.verdict} | ${v ? quote(visibleText(v.messages)).replace(/\|/g, "\\|") : "-"} | ${v?.messages.length ?? "-"} | ${v ? `${v.counter} / ${r.serverCounter}` : "-"} | ${v?.loading ?? "-"} | ${r.connections} |`,
    );
  }
  for (const r of result.results) {
    const failing = r.checks.filter((c) => !c.pass);
    if (failing.length === 0 && !r.error) continue;
    out.push("");
    out.push(`## ${r.client}`);
    if (r.error) out.push(`Error: ${r.error}`);
    for (const c of failing) out.push(`- ${CHECK_LABELS[c.id]}: expected ${quote(c.expected)}, got ${quote(c.actual)}`);
  }
  for (const m of minimized) {
    out.push("");
    out.push(`## Shortest verified reproduction (${m.client})`);
    out.push("");
    out.push(`${m.minimalEvents} of ${m.originalEvents} events, ${m.runs} runs. Save it as a file and run \`streamtwice run --config <file>\`.`);
    out.push("");
    out.push("```json");
    out.push(JSON.stringify(m.scenario, null, 2));
    out.push("```");
  }
  return `${out.join("\n")}\n`;
}
