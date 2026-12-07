# n8n AI Procurement Guardrail Workflow

An importable [n8n](https://n8n.io) workflow template that routes every AI-initiated purchase order through Vouchly before executing a supplier order and syncing the draft purchase invoice to Moneybird.

## Workflow Architecture

1. **AI Procurement Trigger (Webhook `POST /webhook/ai-procurement-order`)**: Receives `{ orderId, agentName, supplierName, amount, currency, description }`.
2. **Vouchly: Request Purchase Mandate (`POST /api/mandates`)**: Sends `Authorization: Bearer {{ $env.VOUCHLY_API_KEY }}` and a deterministic `Idempotency-Key` (`n8n-<orderId>`).
3. **Route Mandate Decision (Switch Node)**:
   - **`APPROVED`** -> Proceeds straight to **Execute Supplier Order (Approved)**. Vouchly automatically syncs the draft purchase invoice to Moneybird when connected.
   - **`PENDING_APPROVAL`** -> Enters a **Wait 30s -> Poll `GET /api/mandates/:id`** loop until a human approves or rejects via Vouchly's 1-click Slack/Email approval link.
   - **`REJECTED`** -> Routes cleanly to **Log Policy Rejection** without executing the order.

## Setup

1. In n8n, go to **Workflows -> Import from File** and select [`workflow.json`](./workflow.json).
2. Set the environment variable `VOUCHLY_API_KEY=vch_live_your_api_key` in your n8n instance (and optionally `VOUCHLY_API_URL=https://api.vouchly.eu`).
3. Activate the workflow and trigger it:
   ```bash
   curl -X POST https://your-n8n-instance/webhook/ai-procurement-order \
     -H "Content-Type: application/json" \
     -d '{
       "orderId": "ord-2026-101",
       "supplierName": "Bol.com Zakelijk",
       "amount": 250,
       "currency": "EUR",
       "description": "Office supplies for Q4"
     }'
   ```
