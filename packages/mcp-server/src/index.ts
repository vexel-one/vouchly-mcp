#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_VOUCHLY_API_URL, VouchlyApiClient } from "./client.js";
import { createVouchlyMcpServer } from "./server.js";

async function main(): Promise<void> {
  // Allow startup without VOUCHLY_API_KEY so automated MCP directory crawlers
  // (Smithery, Glama, PulseMCP) can inspect `initialize` and `tools/list`.
  // Individual `tools/call` executions enforce VOUCHLY_API_KEY at request time.
  const apiKey = process.env.VOUCHLY_API_KEY?.trim() ?? "";
  const apiUrl = process.env.VOUCHLY_API_URL?.trim() || DEFAULT_VOUCHLY_API_URL;
  const client = new VouchlyApiClient({ apiKey, apiUrl });
  const server = createVouchlyMcpServer(client);
  const transport = new StdioServerTransport();

  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(
    `Fatal error starting @vouchly/mcp-server: ${err instanceof Error ? err.message : String(err)}\n`
  );
  process.exit(1);
});
