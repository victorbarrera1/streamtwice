# Scenario files

Print the JSON Schema with `streamtwice schema`. A scenario:

```json
{
  "schemaVersion": 1,
  "name": "my-case",
  "description": "optional",
  "events": [
    { "type": "message-start", "id": "e1", "messageId": "m1", "role": "assistant" },
    { "type": "delta", "id": "e2", "messageId": "m1", "text": "Hola" },
    { "type": "action", "id": "e3", "actionId": "add-to-cart-1", "kind": "increment" },
    { "type": "message-end", "id": "e4", "messageId": "m1" },
    { "type": "done", "id": "e5" }
  ],
  "fault": { "mode": "replay", "cutAfter": 2, "replay": "all" },
  "timeoutMs": 5000
}
```

Rules checked when the file is loaded (exit code 2 otherwise):

- event ids are unique;
- `delta` and `message-end` refer to a message that was started;
- `cutAfter` is required for `replay` and `terminal` and must be smaller than the number of events;
- `replay` is only allowed in `replay` mode.

`action` events have one kind, `increment`, which adds one to a local counter on the test server.
That is the only side effect StreamTwice ever performs.

Examples: [examples/scenarios](../examples/scenarios).
