# Vouchly MCP Quickstart (Claude Desktop, Cursor & Windsurf)

Connect any MCP-compatible AI assistant to [Vouchly](https://vouchly.eu) in 60 seconds using `@vouchly/mcp-server`.

## 1. Prerequisites

1. Activate a **Free Sandbox** workspace (50 mandates/month, no credit card) at https://vouchly.eu/billing.
2. In your Vouchly Dashboard (https://vouchly.eu/dashboard):
   - Add a supplier to your whitelist (e.g. `Bol.com Zakelijk`).
   - Set an auto-approve threshold (e.g. `€500`) and monthly budget (e.g. `€5,000`).
   - Add your Slack webhook URL or approval email for 1-click approvals.
   - Create an AI agent and copy its `vch_live_...` API key.

## 2. Install the MCP Config

- **Claude Desktop:** Copy [`claude_desktop_config.json`](./claude_desktop_config.json) into:
  - macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
  - Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- **Cursor:** Copy [`.cursor/mcp.json`](./.cursor/mcp.json) into your project's `.cursor/mcp.json`.
- **Or run the CLI automatically:**
  ```bash
  npx @vouchly/cli init
  ```

Replace `vch_live_your_api_key` with your real key and restart Claude Desktop / Cursor.

## 3. End-to-End Walkthrough (Human-in-the-Loop €2,500 Purchase)

Try these prompts in order with your assistant:

1. **Inspect spend rules before ordering (`get_spend_policy`):**
   > *"Check our Vouchly spend policy — which suppliers are whitelisted, what is our auto-approve limit, and how much monthly budget remains?"*
   - The agent calls `get_spend_policy` and reads `allowedSuppliers`, `effectiveAutoApproveLimit` (`€500.00`), and `remainingMonthlyBudget`.

2. **Submit an above-threshold €2,500 purchase (`request_purchase_mandate`):**
   > *"Request a purchase mandate from Bol.com Zakelijk for €2,500 for 5x Dell UltraSharp monitors for the new engineering team."*
   - The agent calls `request_purchase_mandate` (auto-generating a UUID `Idempotency-Key`).
   - Because `€2,500 > €500`, Vouchly returns `"status": "PENDING_APPROVAL"` and instructs the agent **not** to place the order yet.

3. **Approve via 1-Click Slack / Email Link:**
   - Open the Email (Resend) or Slack notification sent by Vouchly.
   - Click **Approve Purchase** on the HMAC-signed `/approve/<mandateId>?token=...` page and enter your approver name.
   - Vouchly records the approval in the immutable audit log and syncs a draft purchase invoice to Moneybird (if connected).

4. **Poll until approved (`check_mandate_status`):**
   > *"Check the status of that Vouchly mandate now."*
   - The agent calls `check_mandate_status` with the `mandateId`, receives `"status": "APPROVED"` along with the `poNumber`, and can now safely proceed with the order.
