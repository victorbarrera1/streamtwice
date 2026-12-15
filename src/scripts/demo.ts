/**
 * Demo: run the acceptance scenarios and check that the detector judges each client correctly.
 * Exits 0 only when every expected failure is caught and every expected pass is confirmed.
 *   npm run demo                      # Node observer, no browser needed
 *   npm run demo -- --observer browser  # Playwright + Chromium
 */
import { parseArgs } from "node:util";
import { visibleText } from "../core/expect.js";
import { runCase, type ObserverName } from "../node/engine.js";
import { builtinScenario } from "../node/scenarios.js";

const { values } = parseArgs({ options: { observer: { type: "string", default: "node" } } });
const observer = values.observer as ObserverName;

interface Expectation {
  title: string;
  scenario: string;
  cutAfter?: number;
  expect: Record<string, "pass" | "fail">;
}

const cases: Expectation[] = [
  { title: "Cut after «Hola», server repeats on reconnect", scenario: "reconnect", cutAfter: 2, expect: { buggy: "fail", fixed: "pass" } },
  { title: "Replay repeats the add-to-cart action", scenario: "action-replay", expect: { buggy: "fail", fixed: "pass" } },
  { title: "Two identical chunks with different ids", scenario: "identical-chunks", expect: { buggy: "fail", fixed: "pass", "text-dedupe": "fail" } },
  { title: "Same action ID sent twice", scenario: "duplicate-action-id", expect: { buggy: "fail", fixed: "pass" } },
  { title: "Terminal cut: reconnects refused", scenario: "terminal", expect: { buggy: "fail", fixed: "pass" } },
  { title: "Healthy stream (no false alarms)", scenario: "healthy", expect: { buggy: "pass", fixed: "pass", "text-dedupe": "pass" } },
];

let wrong = 0;
let inconclusive = 0;
console.log(`StreamTwice demo · observer ${observer}\n`);
for (const c of cases) {
  const result = await runCase({ scenario: builtinScenario(c.scenario, c.cutAfter), clients: Object.keys(c.expect), observer });
  console.log(`${c.title} (${c.scenario})`);
  for (const r of result.results) {
    const want = c.expect[r.client];
    const right = r.verdict === want;
    if (r.verdict === "inconclusive") inconclusive += 1;
    else if (!right) wrong += 1;
    const view = r.view
      ? `${JSON.stringify(visibleText(r.view.messages))} · counter ${r.view.counter}/${r.serverCounter} · loading ${r.view.loading}${r.view.error ? ` · error "${r.view.error.message}"` : ""}`
      : (r.error ?? "no observation");
    const failing = r.checks.filter((x) => !x.pass).map((x) => x.id);
    console.log(
      `  ${right ? "ok  " : r.verdict === "inconclusive" ? "??  " : "WRONG"} ${r.client.padEnd(11)} ${r.verdict.padEnd(12)} ${view}${failing.length ? ` [${failing.join(", ")}]` : ""}`,
    );
  }
  console.log("");
}

if (inconclusive > 0) {
  console.log(`Demo inconclusive: ${inconclusive} run(s) could not be observed with the ${observer} observer.`);
  process.exitCode = 3;
} else if (wrong > 0) {
  console.log(`Demo FAILED: the detector got ${wrong} verdict(s) wrong.`);
  process.exitCode = 1;
} else {
  console.log("Demo passed: every bug was caught and every correct client passed.");
}
