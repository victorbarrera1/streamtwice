# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Setup

```bash
npm ci
npm run build
npm test
npm run demo
npm run test:mcp
```

Node.js 22.12 or later. Everything runs on `127.0.0.1`; no accounts or API keys.

## Branches and commits

- Work on a `feature/<topic>` branch created from `develop`; pull requests target `develop`.
- `main` only receives releases.
- Small commits, one topic each, in the form `type(scope): description`
  (`feat`, `fix`, `docs`, `test`, `chore`, `refactor`).

## What a change needs

- Strict TypeScript, no `any` without a reason in a comment.
- A test for every behaviour change. Integration tests use the real local server, not mocks.
- `npm run demo` must still exit 0: every expected failure caught, every correct client passing.
- Never write to stdout from code that the MCP server runs; use stderr.

## Good first issue

Add a scenario where the server reconnects with **new** event ids for already-sent text
(a server restart). Write it in `src/node/scenarios.ts`, decide what the oracle should expect,
and add a test in `test/engine.test.ts`.
