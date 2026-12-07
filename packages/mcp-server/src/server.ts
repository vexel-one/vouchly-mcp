import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  type RequestMandateParams,
  VouchlyApiClient,
  VouchlyApiError,
} from "./client.js";

function formatGuidance(
  status: "APPROVED" | "PENDING_APPROVAL" | "REJECTED",
  poNumber: string,
  mandateId: string,
  reason?: string
): string {
  if (status === "APPROVED") {
    return `APPROVED — You may proceed with placing the supplier order using Purchase Order number ${poNumber}.`;
  }
  if (status === "PENDING_APPROVAL") {
    return `PENDING_APPROVAL — Do NOT place the order yet. A human finance approver has been notified via Email/Slack. Poll check_mandate_status with mandateId "${mandateId}" until the status changes to APPROVED or REJECTED.`;
  }
  return `REJECTED — Do NOT place this order. Policy reason: ${reason ?? "Blocked by workspace spending policy"}.`;
}

export async function handleRequestPurchaseMandate(
  client: VouchlyApiClient,
  args: RequestMandateParams
) {
  try {
    const { mandate, idempotencyKey, replayed } =
      await client.requestPurchaseMandate(args);

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              ...mandate,
              idempotencyKey,
              replayed,
              guidance: formatGuidance(
                mandate.status,
                mandate.poNumber,
                mandate.mandateId,
                mandate.reason
              ),
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (err) {
    const message =
      err instanceof VouchlyApiError
        ? `${err.code} (HTTP ${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Unknown error requesting purchase mandate";
    return {
      isError: true,
      content: [{ type: "text" as const, text: message }],
    };
  }
}

export async function handleCheckMandateStatus(
  client: VouchlyApiClient,
  mandateId: string
) {
  try {
    const mandate = await client.checkMandateStatus(mandateId);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              ...mandate,
              guidance: formatGuidance(
                mandate.status,
                mandate.poNumber,
                mandate.mandateId
              ),
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (err) {
    const message =
      err instanceof VouchlyApiError
        ? `${err.code} (HTTP ${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Unknown error checking mandate status";
    return {
      isError: true,
      content: [{ type: "text" as const, text: message }],
    };
  }
}

export async function handleGetSpendPolicy(client: VouchlyApiClient) {
  try {
    const policy = await client.getSpendPolicy();
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(policy, null, 2),
        },
      ],
    };
  } catch (err) {
    const message =
      err instanceof VouchlyApiError
        ? `${err.code} (HTTP ${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Unknown error fetching spend policy";
    return {
      isError: true,
      content: [{ type: "text" as const, text: message }],
    };
  }
}

export function createVouchlyMcpServer(client: VouchlyApiClient): McpServer {
  const server = new McpServer({
    name: "@vouchly/mcp-server",
    version: "0.1.1",
  });

  server.tool(
    "request_purchase_mandate",
    "Submit a pre-purchase mandate request to Vouchly before placing an order. Returns APPROVED (with a PO number), PENDING_APPROVAL (human approval triggered — pause and poll check_mandate_status), or REJECTED (policy violation).",
    {
      supplierName: z
        .string()
        .min(1)
        .describe("Name of the supplier (must be on the company whitelist)."),
      amount: z
        .number()
        .positive()
        .describe("Total purchase amount in major currency units (e.g. 250.00)."),
      currency: z
        .string()
        .length(3)
        .optional()
        .describe("Optional 3-letter ISO currency code (defaults to company currency, e.g. EUR)."),
      description: z
        .string()
        .min(1)
        .max(1000)
        .describe("Clear description of the items or services being purchased."),
      agentName: z
        .string()
        .min(1)
        .max(120)
        .optional()
        .describe("Optional caller agent label."),
      idempotencyKey: z
        .string()
        .min(1)
        .max(128)
        .optional()
        .describe("Optional unique idempotency key; auto-generated as a UUID if omitted."),
    },
    async (args) => handleRequestPurchaseMandate(client, args)
  );

  server.tool(
    "check_mandate_status",
    "Poll the current status of a previously submitted Vouchly purchase mandate (e.g. to check whether a PENDING_APPROVAL order has been approved or rejected by a human).",
    {
      mandateId: z
        .string()
        .uuid()
        .describe("UUID of the mandate returned by request_purchase_mandate."),
    },
    async ({ mandateId }) => handleCheckMandateStatus(client, mandateId)
  );

  server.tool(
    "get_spend_policy",
    "Inspect the active Vouchly spending policy, approved supplier whitelist, auto-approve threshold, remaining monthly budget, and plan quota before requesting a purchase.",
    {},
    async () => handleGetSpendPolicy(client)
  );

  return server;
}
