# @vouchly/cli

Official command-line interface for [Vouchly](https://vouchly.eu) — configure AI agent spend guardrails, inspect policy status, test mandates, and wire up `@vouchly/mcp-server` in seconds.

## Quickstart

```bash
npx @vouchly/cli init
npx @vouchly/cli status
npx @vouchly/cli test --supplier "Bol.com Zakelijk" --amount 250 --description "USB-C dock"
npx @vouchly/cli mandates list
```

Credentials are stored in `~/.vouchly/config.json` with `0600` permissions (or override via `VOUCHLY_API_KEY` and `VOUCHLY_API_URL`).
