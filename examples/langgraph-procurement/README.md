# LangGraph Procurement Agent + Vouchly Guardrails

A runnable TypeScript [LangGraph](https://langchain-ai.github.io/langgraphjs/) starter showing how to gate an autonomous procurement agent behind Vouchly's deterministic pre-purchase policy engine before placing a supplier order.

## What It Demonstrates

- **Bearer Auth (`Authorization: Bearer <VOUCHLY_API_KEY>`)** calling `POST https://api.vouchly.eu/api/mandates`.
- **Deterministic `Idempotency-Key`** derived from `orderId` so LangGraph retries never double-spend or create duplicate mandates (and payload tampering is caught with `409 IdempotencyKeyConflict`).
- **Conditional Graph Routing:**
  - `APPROVED` -> immediately executes the supplier order with the issued `poNumber`.
  - `PENDING_APPROVAL` -> polls `GET /api/mandates/:id` while a human approves via Vouchly's 1-click Slack/Email link.
  - `REJECTED` -> aborts cleanly without touching the supplier API.

## Run Locally

```bash
cd examples/langgraph-procurement
npm install

export VOUCHLY_API_KEY="vch_live_your_api_key"
export SUPPLIER_NAME="Bol.com Zakelijk"
export ORDER_AMOUNT="250"
export ORDER_DESCRIPTION="2x USB-C docking stations"

npm start
```

To test human-in-the-loop escalation, set `ORDER_AMOUNT="2500"` (above your auto-approve limit), click the 1-click approval link sent to your Slack/Email, and watch the graph automatically resume into `execute_order`.
