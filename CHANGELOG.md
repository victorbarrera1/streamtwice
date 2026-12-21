# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-21

### Fixed
- Browser observer: a cut no longer drops events the page had not read yet. The server now waits
  300 ms before cutting when a real browser reads the stream (15 ms for the Node observer), so the
  `identical-chunks` scenario judges the buggy client the same way every run.

## [0.1.0] - 2026-12-15

### Added
- Local SSE test server with numbered events, replay and terminal faults, and a real action counter.
- Reference chat clients: `buggy`, `fixed` and `text-dedupe`.
- Oracle that derives the expected end state from the script, and seven checks.
- Seven built-in scenarios and JSON scenario files with a JSON Schema.
- Minimizer that finds the shortest verified reproduction.
- CLI: `run`, `list`, `serve`, `schema`, human, JSON and Markdown output, timeline file, exit codes.
- MCP server over stdio with `run_stream_case` and `list_scenarios`.
- Node observer (no browser) and Playwright browser observer.
- Example configs for Claude Code, OpenAI Codex, Cursor and Google Antigravity.
