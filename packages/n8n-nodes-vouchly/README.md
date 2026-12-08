# n8n-nodes-vouchly

Official [n8n](https://n8n.io) community node and **AI Agent Tool** for **[Vouchly](https://vouchly.eu)** — deterministic pre-purchase spend guardrails, supplier whitelists, 1-click human approvals, and automatic Moneybird pre-accounting for AI procurement agents.

## Features

- **Native AI Agent Tool (`usableAsTool: true`):** Attach Vouchly directly as a tool on any n8n **AI Agent** node with `$fromAI(...)` expressions.
- **Deterministic Spend Guardrails:** Evaluate vendor, amount, currency, and justification against company-wide and per-agent limits before any checkout or payment executes.
- **Idempotent Retries:** Send `Idempotency-Key` headers to safely retry requests without duplicating Purchase Orders.
- **Instant Credential Validation:** Built-in credential test validates your `vch_live_...` API key on save.

## Installation

### In n8n Community Nodes UI (Recommended)

1. Open your n8n instance and go to **Settings → Community Nodes**.
2. Click **Install a community node**.
3. Enter `n8n-nodes-vouchly` and click **Install**.

### Via npm (Self-Hosted)

```bash
npm install n8n-nodes-vouchly
```

## Credentials Setup

1. Sign up for a Free Sandbox (50 mandates/month, €0/mo) at [vouchly.eu](https://vouchly.eu) and generate an agent API key in **Dashboard → Agents & Integrations**.
2. In n8n, create a new **Vouchly API** credential:
   - **API Key:** `vch_live_...`
   - **Base URL:** `https://api.vouchly.eu` (or your staging URL, e.g. `https://staging-api.vouchly.eu`)
3. Save — n8n automatically tests your key against `GET /api/mandates?limit=1`.

## Using Vouchly as an n8n AI Agent Tool

Because `Vouchly` sets `usableAsTool: true`, you can connect it directly to the **Tools** port of an **AI Agent** node:

1. Add an **AI Agent** node and attach **Vouchly** under **Tool**.
2. Select **Resource:** `Mandate` and **Operation:** `Create / Evaluate`.
3. Use `$fromAI(...)` expressions for **Supplier**, **Amount**, and **Description** (or let n8n auto-fill them from the tool description).
4. Add a second Vouchly tool with **Operation:** `Get` so the agent can poll `mandateId` after a human approves a `PENDING_APPROVAL` request.

## Branching on Mandate Status in Workflows

After a **Vouchly → Mandate → Create / Evaluate** node, add a **Switch** node on `={{ $json.status }}`:

- **`APPROVED`**: Proceed to your checkout, supplier API, or ERP node using `={{ $json.poNumber }}`. (If Moneybird is connected in Vouchly, a draft purchase invoice is synced automatically.)
- **`PENDING_APPROVAL`**: Pause or notify the requester — Vouchly automatically sends a 1-click Slack/Email approval link to your finance team. Poll with **Vouchly → Mandate → Get** (`mandateId`) to check when it becomes `APPROVED`.
- **`REJECTED`**: Stop the order and log `={{ $json.reason }}` (e.g. `"Supplier not on whitelist"` or `"Monthly budget exceeded"`).

## Operations

| Resource | Operation | Endpoint | Description |
| :--- | :--- | :--- | :--- |
| `Mandate` | **Create / Evaluate** (`create`) | `POST /api/mandates` | Evaluate a purchase request against spend limits & whitelists |
| `Mandate` | **Get** (`get`) | `GET /api/mandates/:id` | Retrieve current mandate status & details |
| `Mandate` | **List** (`list`) | `GET /api/mandates` | List recent mandates filtered by status and limit |

## License

MIT — see [vexel-one/vouchly-mcp](https://github.com/vexel-one/vouchly-mcp).
