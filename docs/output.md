# JSON output

`streamtwice run --format json` and the MCP tool `run_stream_case` return the same object
(`schemaVersion: 1`). Fields may be added in minor versions; renames or removals bump `schemaVersion`.

```jsonc
{
  "schemaVersion": 1,
  "tool": "streamtwice",
  "version": "0.1.0",
  "observer": "node",
  "scenario": { /* the scenario that ran */ },
  "expected": { "messages": [{ "messageId": "m1", "text": "Hola mundo" }], "counter": 1, "status": "done", "expectRecoverableError": false },
  "verdict": "fail",                       // fail > inconclusive > pass
  "results": [
    {
      "client": "buggy",
      "verdict": "fail",
      "checks": [{ "id": "visible-text", "pass": false, "expected": "Hola mundo", "actual": "HolaHola mundo\n" }],
      "view": { "messages": [...], "counter": 1, "loading": false, "status": "done" },
      "serverCounter": 1,                  // side effects the server really executed
      "settled": true,
      "connections": 2,
      "durationMs": 31,
      "timeline": [{ "t": 0, "source": "server", "kind": "connection-open", ... }]
    }
  ],
  "minimized": []                          // with --minimize: shortest verified reproductions
}
```

Check ids: `visible-text`, `message-count`, `action-counter`, `side-effects`, `loading-cleared`,
`final-status`, `recoverable-error` (terminal cuts only).

`--timeline file.json` writes `{ schemaVersion, scenario, timeline: { <client>: [...] } }`.
The MCP tool leaves timelines out unless `includeTimeline` is true.
