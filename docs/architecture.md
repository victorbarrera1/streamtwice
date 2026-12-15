# Architecture

```
scenario (JSON) ──► local SSE server (127.0.0.1, random port)
                     │  numbered events, fault injection, real action counter
                     ▼
               runChat transport (fetch + SSE parser + Last-Event-ID reconnects)
                     │
           ┌─────────┼─────────────┐
         buggy     fixed      text-dedupe        ◄─ ClientLogic: apply(event), onConnectionLost, onGiveUp, view()
           │         │             │
           ▼         ▼             ▼
       observer: node (logic in Node)  or  browser (Playwright reads the page's data-testid)
                     │
                     ▼
       oracle (computeExpected from the script) ──► checks ──► verdict, timeline, report, minimizer
```

## Pieces

| Path | Role |
|---|---|
| `src/core/types.ts` | Scenario, wire event, chat view and timeline types |
| `src/core/sse.ts` | SSE encoder and incremental parser (CR, LF, CRLF, comments) |
| `src/core/clients.ts` | The three reference clients |
| `src/core/transport.ts` | `runChat`: reads the stream, applies events, posts actions, reconnects up to 3 times |
| `src/core/expect.ts` | The oracle and the checks |
| `src/core/render.ts` | HTML for a chat view, with `data-testid` hooks |
| `src/node/server.ts` | Local SSE server with fault injection and a non-idempotent action endpoint |
| `src/node/engine.ts` | `runCase`: one server, one run per client, observers, verdicts |
| `src/node/minimize.ts` | Shortest verified reproduction |
| `src/node/cli.ts` / `src/node/mcp.ts` | The two front ends over the same engine |
| `src/browser/` | The page that the browser observer and `serve` load |

## The oracle

The expected end state never comes from a client. It is computed from the script:

- every event id counts once, so repeated deliveries do not change the expected text;
- two `delta` events with identical text and different ids are both kept;
- every distinct `actionId` runs once;
- on a terminal cut only the events before the cut are deliverable, the chat must stop loading and
  show a recoverable error.

## Fault modes

| Mode | Behaviour |
|---|---|
| `none` | Stream the whole script |
| `replay` | Close the socket after `cutAfter` events. On reconnect, `replay: "all"` restarts at event 1, a number rewinds that many events before `Last-Event-ID`, `0` resumes correctly |
| `terminal` | Close after `cutAfter`; every reconnect gets HTTP 503 |

## Minimizer

It first tries the smallest `cutAfter` that still fails, then removes single events greedily while the
same check keeps failing. Every candidate is run against the real server; the default budget is 80 runs.
