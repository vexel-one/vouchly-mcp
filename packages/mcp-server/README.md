# @vouchly/mcp-server

Official Model Context Protocol (MCP) server for [Vouchly](https://vouchly.eu) — give your AI agents a corporate budget, not a blank check.

## Quick Setup (Claude Desktop / Cursor / Windsurf)

Add this snippet to `claude_desktop_config.json` or `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "vouchly": {
      "command": "npx",
      "args": ["-y", "@vouchly/mcp-server"],
      "env": {
        "VOUCHLY_API_KEY": "vch_live_your_api_key"
      }
    }
  }
}
```

Optionally set `VOUCHLY_API_URL` (defaults to `https://api.vouchly.eu`).

## Exposed Tools

- `get_spend_policy` — Inspect approved suppliers, remaining monthly budget, auto-approve limits, and plan quota.
- `request_purchase_mandate` — Submit a pre-purchase mandate with automatic UUID `Idempotency-Key` generation.
- `check_mandate_status` — Poll whether a `PENDING_APPROVAL` order was approved or rejected by a human.

## Docker (Glama / Self-Hosted Stdio)

```bash
docker build -t vouchly-mcp .
docker run -i --rm -e VOUCHLY_API_KEY="vch_live_your_api_key" vouchly-mcp
```
