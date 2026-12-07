# Vouchly Spend Guardrails — Agent Playbook

Whenever a task involves purchasing software, API credits, cloud infrastructure, domains, or any vendor goods/services, follow this strict pre-purchase workflow using the `vouchly` MCP tools:

1. **Check spend rules first (`get_spend_policy`):**
   - Call `get_spend_policy` before proposing or initiating any purchase to inspect active monthly budget limits, remaining budget, auto-approve thresholds, currency, and the approved supplier whitelist.
2. **Request a purchase mandate before spending (`request_purchase_mandate`):**
   - Call `request_purchase_mandate` with `supplierName`, `amount`, `currency`, and a clear `description`/justification **before** taking any payment, checkout, or order action.
3. **Enforce the returned decision strictly:**
   - **`APPROVED`**: Proceed with the purchase and reference the returned `poNumber` on the order.
   - **`PENDING_APPROVAL`**: Pause immediately — do **not** place the order. Inform the user that human approval was triggered via Slack/Email (or share the approval link if provided by the workspace), and call `check_mandate_status` with the `mandateId` once approved to confirm `"status": "APPROVED"`.
   - **`REJECTED`**: Never proceed with the purchase. Report the policy `reason` clearly to the user.
