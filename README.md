# Vouchly MCP, CLI & Starter Integrations

> **Give your AI agents a corporate budget, not a blank check.**

Official open-source packages and runnable starter integrations for [Vouchly](https://vouchly.eu) — deterministic pre-purchase spend guardrails, 1-click Slack/Email human approvals, and automatic Moneybird draft invoice sync for autonomous AI agents.

- **Public API Docs:** https://vouchly.eu/docs
- **LLM Discovery Index:** https://vouchly.eu/llms.txt & https://vouchly.eu/llms-full.txt
- **Free Developer Sandbox (50 mandates/mo, no credit card):** https://vouchly.eu/billing
- **Glama MCP Directory:** [![Vouchly MCP server](https://glama.ai/mcp/servers/vexel-one/vouchly-mcp/badges/score.svg)](https://glama.ai/mcp/servers/vexel-one/vouchly-mcp)

---

## Packages

### 1. [`@vouchly/mcp-server`](./packages/mcp-server)

Official Model Context Protocol (MCP) server (stdio transport) for Claude Desktop, Cursor, Windsurf, and any MCP-compatible agent.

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

Exposed tools:
- `get_spend_policy` — Inspect approved suppliers, auto-approve threshold, remaining monthly budget, and plan quota.
- `request_purchase_mandate` — Submit a pre-purchase mandate with automatic UUID `Idempotency-Key` generation.
- `check_mandate_status` — Poll whether a `PENDING_APPROVAL` order was approved or rejected by a human.

### 2. [`@vouchly/cli`](./packages/cli)

Zero-dependency CLI to configure credentials (`~/.vouchly/config.json`, mode `0600`), wire up MCP configs, inspect workspace limits, and test mandates from your terminal:

```bash
npx @vouchly/cli init
npx @vouchly/cli status
npx @vouchly/cli test --supplier "Bol.com Zakelijk" --amount 250 --description "USB-C dock"
npx @vouchly/cli mandates list
```

---

## Runnable Starter Integrations ([`examples/`](./examples))

- **[MCP Quickstart](./examples/mcp-quickstart)** — Copy-paste `claude_desktop_config.json` & `.cursor/mcp.json` with a full €2,500 human-in-the-loop walkthrough.
- **[LangGraph Procurement Agent (TypeScript)](./examples/langgraph-procurement)** — Runnable `StateGraph` calling `POST https://api.vouchly.eu/api/mandates` with `Authorization: Bearer`, deterministic `Idempotency-Key`, and human approval polling.
- **[n8n Procurement Workflow](./examples/n8n-procurement-workflow)** — Importable `workflow.json` routing `APPROVED`, `PENDING_APPROVAL` (30s polling loop), and `REJECTED` before downstream Moneybird sync.

---

## License

MIT — see [LICENSE](./LICENSE).
