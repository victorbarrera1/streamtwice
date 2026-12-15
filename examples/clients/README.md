# MCP client configs

Each folder holds the file in the place its client looks for a project-level config.
Copy the hidden folder (or file) into the root of the project where you want the tool,
then replace `/ABSOLUTE/PATH/TO/streamtwice` with the folder where you ran `npm ci && npm run build`.

| Client | File | Format source |
|---|---|---|
| Claude Code | `claude-code/.mcp.json` | Claude Code docs, project scope `.mcp.json` |
| OpenAI Codex | `codex/.codex/config.toml` | Codex config reference, `mcp_servers.<id>.command/args` |
| Cursor | `cursor/.cursor/mcp.json` | Cursor docs, project `.cursor/mcp.json` |
| Google Antigravity | `antigravity/.agents/mcp_config.json` | antigravity.google/docs/mcp, workspace `.agents/mcp_config.json` |

If you installed the package globally (`npm install -g .` from this folder), you can use
`"command": "streamtwice-mcp"` with no `args` instead.

Status: these files follow each client's documented format and `npm test` checks that they parse
and point at the MCP entry point. None of the four clients has been run against StreamTwice yet;
see "Client compatibility" in the README for what is verified.
