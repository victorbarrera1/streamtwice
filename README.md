# StreamTwice

**Catch the streaming chat bug where a reconnect shows "HolaHola mundo" and runs the same action twice.**

[Español](README.es.md)

![streamtwice demo in the terminal](docs/demo.gif)

StreamTwice is a local, deterministic test bench for chat UIs that stream over Server-Sent Events (SSE).
It plays a scripted conversation with numbered events, cuts the connection exactly where you ask,
makes the server repeat events on reconnect the way many real servers do, and then judges each chat
client on what the user would actually see:

- the final visible text,
- the number of messages,
- the action counter in the UI **and** the side effects the server really executed,
- whether the loading indicator stopped, and whether a terminal cut ends in a recoverable error.

When a client fails, StreamTwice can shrink the script to the shortest case that still fails, running
every candidate for real. No model APIs, no network beyond `127.0.0.1`, no accounts.

```text
$ streamtwice run --scenario reconnect --cut-after 2
StreamTwice 0.1.0 · scenario "reconnect" (cut after event 2, server repeats everything) · observer node
Expected: "Hola mundo" · 1 message(s) · 1 action(s) · status done

✗ FAIL  buggy: "HolaHola mundo\n" · 2 message(s) · counter 1 (server 1) · loading false · 2 connection(s)
        Visible text: expected "Hola mundo", got "HolaHola mundo\n"
        Number of messages: expected 1, got 2
✓ PASS  fixed: "Hola mundo" · 1 message(s) · counter 1 (server 1) · loading false · 2 connection(s)

Result: FAIL (1 of 2 client(s) failed)
```

(Real output from this repository. Exit code 1, because a client failed.)

## Why it exists

Resuming an SSE stream looks simple: send `Last-Event-ID`, carry on. In practice servers replay
events, clients append whatever arrives, and a "fix" that drops repeated text also drops legitimate
repeated text ("ja" + "ja" becomes "ja"). The side effect is worse than the text: an "add to cart" or
"book this slot" event that is replayed runs twice.

Mock LLM servers help you test the happy path and provider errors. Network fault proxies can cut a TCP
connection. Neither knows which event the user already saw, what the screen should end up showing, or
how many times a side effect really ran. StreamTwice derives the expected end state from the script
itself (unique event ids, distinct action ids) and checks the UI and the server against it.

## Install

Requirements: Node.js 22.12 or later, npm.

```bash
git clone https://github.com/victorbarrera1/streamtwice.git
cd streamtwice
npm ci
npm run build
npm link            # optional: puts `streamtwice` and `streamtwice-mcp` on your PATH
```

The default observer runs the chat client logic in Node against the real local SSE server, so it needs
no browser. To observe the actual page in Chromium with Playwright:

```bash
npx playwright install chromium
streamtwice run --scenario reconnect --observer browser
```

## Usage

```bash
streamtwice list                                    # built-in scenarios and clients
streamtwice run --scenario reconnect --cut-after 2  # the case from the spec
streamtwice run --scenario terminal --client all --minimize
streamtwice run --config examples/scenarios/two-replies-tool-call.json --format json
streamtwice run --scenario action-replay --timeline timeline.json --report report.md
streamtwice serve                                   # side-by-side page: buggy vs fixed, slowed down
streamtwice schema                                  # JSON Schema for scenario files
```

### Built-in scenarios

| Scenario | What happens | What it catches |
|---|---|---|
| `healthy` | No fault | False alarms |
| `reconnect` | Cut after «Hola», server repeats everything | Duplicated text and messages |
| `resume` | Same cut, server honours `Last-Event-ID` | Shows the bug needs a replaying server |
| `action-replay` | Cut right after the action event | A side effect executed twice |
| `identical-chunks` | "ja" + "ja" with different ids, then a replay | Fixes that dedupe by text |
| `duplicate-action-id` | Same `actionId` under two event ids | Non-idempotent actions |
| `terminal` | Cut, every reconnect gets HTTP 503 | Endless spinner, no way to retry |

### Clients

- `buggy`: appends every event and runs every action; on give-up it keeps loading.
- `fixed`: dedupes by event id and action id, resumes with `Last-Event-ID`, stops loading and offers Retry.
- `text-dedupe`: a plausible wrong fix that drops consecutive identical text.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Every client passed |
| 1 | At least one client failed a check |
| 2 | Usage or scenario error |
| 3 | Inconclusive (for example, Chromium missing for `--observer browser`) |
| 4 | Internal error |

JSON output (`--format json`) carries `schemaVersion: 1`. See [docs/output.md](docs/output.md).

## MCP server

`streamtwice-mcp` is a local MCP server over stdio that uses the same engine as the CLI. Logs go to
stderr; stdout carries only MCP messages. Tools:

- `run_stream_case`: `scenario` or inline `config`, `cutAfter`, `clients`, `minimize`, `includeTimeline`.
- `list_scenarios`.

Config files for each client are in [examples/clients](examples/clients). Replace
`/ABSOLUTE/PATH/TO/streamtwice` with your clone.

**Claude Code** (`.mcp.json` in the project root)

```json
{ "mcpServers": { "streamtwice": { "type": "stdio", "command": "node", "args": ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"] } } }
```

**OpenAI Codex** (`.codex/config.toml`, trusted projects)

```toml
[mcp_servers.streamtwice]
command = "node"
args = ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"]
```

**Cursor** (`.cursor/mcp.json`)

```json
{ "mcpServers": { "streamtwice": { "type": "stdio", "command": "node", "args": ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"] } } }
```

**Google Antigravity** (`.agents/mcp_config.json` in the workspace)

```json
{ "mcpServers": { "streamtwice": { "command": "node", "args": ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"] } } }
```

### Client compatibility

| Client | Status | Evidence |
|---|---|---|
| MCP protocol (official TypeScript SDK client) | Verified | `npm run test:mcp`: initialize, `tools/list`, `tools/call` over stdio |
| Claude Code | Not verified | Config follows the documented `.mcp.json` format; not run against a real install |
| OpenAI Codex | Not verified | Config follows the documented `mcp_servers` format; not run |
| Cursor | Not verified | Config follows the documented `.cursor/mcp.json` format; not run |
| Google Antigravity | Not verified | Config follows the documented `.agents/mcp_config.json` format; not run |

A protocol test proves the protocol, not a specific client. Reports from real installs are welcome.

## Limitations

- It judges the three built-in reference clients. Pointing it at your own chat page is the next item on
  the roadmap; today you use it to see the failure modes, test a change to the reference logic, or copy
  the `fixed` client's approach.
- The browser observer (Playwright + Chromium) and the `serve` side-by-side page are implemented, but
  they were not run in a browser in the environment where 0.1.0 was built, because Chromium could not be
  downloaded there. The page logic is tested in Node with a fake root element; CI installs Chromium
  and runs `npm run demo:browser`.
- Only SSE over `fetch` with `Last-Event-ID`. WebSockets are out of scope for now.

## Development

```bash
npm ci
npm run build
npm test            # unit and integration tests (real local HTTP server)
npm run demo        # runs every acceptance scenario; exit 0 only if every verdict is right
npm run test:mcp    # MCP protocol check over stdio
npm run demo:browser  # same demo observed in Chromium (needs `npx playwright install chromium`)
```

More: [docs/architecture.md](docs/architecture.md), [docs/scenarios.md](docs/scenarios.md),
[CONTRIBUTING.md](CONTRIBUTING.md), [roadmap](docs/roadmap.md).

## License

MIT, see [LICENSE](LICENSE).
