import crypto from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

type MandateStatus = "APPROVED" | "PENDING_APPROVAL" | "REJECTED";

interface VouchlyMandateResponse {
  mandateId: string;
  poNumber: string;
  status: MandateStatus;
  reason?: string;
  approvedBy?: string | null;
}

const VOUCHLY_API_URL = (
  process.env.VOUCHLY_API_URL ?? "https://api.vouchly.eu"
).replace(/\/+$/, "");
const VOUCHLY_API_KEY = process.env.VOUCHLY_API_KEY?.trim() ?? "";

if (!VOUCHLY_API_KEY) {
  console.error("Missing VOUCHLY_API_KEY environment variable.");
  process.exit(1);
}

/**
 * Derive a deterministic Idempotency-Key from the business order ID so
 * LangGraph retries or checkpoint resumes never create duplicate mandates.
 */
function buildDeterministicIdempotencyKey(orderId: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`langgraph:${orderId}`)
    .digest("hex")
    .slice(0, 24);
  return `lg-${orderId.replace(/[^a-zA-Z0-9._:-]/g, "-")}-${digest}`;
}

const ProcurementState = Annotation.Root({
  orderId: Annotation<string>(),
  supplierName: Annotation<string>(),
  amount: Annotation<number>(),
  currency: Annotation<string>(),
  description: Annotation<string>(),
  mandateId: Annotation<string | undefined>(),
  poNumber: Annotation<string | undefined>(),
  mandateStatus: Annotation<MandateStatus | undefined>(),
  mandateReason: Annotation<string | undefined>(),
  executionResult: Annotation<string | undefined>(),
});

async function requestVouchlyMandate(
  state: typeof ProcurementState.State
): Promise<Partial<typeof ProcurementState.State>> {
  const idempotencyKey = buildDeterministicIdempotencyKey(state.orderId);

  const response = await fetch(`${VOUCHLY_API_URL}/api/mandates`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${VOUCHLY_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      agentName: "langgraph-procurement-agent",
      supplierName: state.supplierName,
      amount: state.amount,
      currency: state.currency,
      description: state.description,
    }),
  });

  if (response.status === 409) {
    throw new Error(
      `IdempotencyKeyConflict: ${idempotencyKey} was already used with a different payload.`
    );
  }
  if (response.status === 402) {
    throw new Error(
      "Vouchly monthly sandbox quota exceeded. Upgrade at https://vouchly.eu/billing."
    );
  }
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Vouchly API error (${response.status}): ${body}`);
  }

  const data = (await response.json()) as VouchlyMandateResponse;
  console.log(
    `[Vouchly] Mandate ${data.poNumber} (${data.mandateId}) -> ${data.status}: ${data.reason ?? ""}`
  );

  return {
    mandateId: data.mandateId,
    poNumber: data.poNumber,
    mandateStatus: data.status,
    mandateReason: data.reason,
  };
}

async function waitForHumanApproval(
  state: typeof ProcurementState.State
): Promise<Partial<typeof ProcurementState.State>> {
  if (!state.mandateId) {
    throw new Error("Cannot poll without mandateId");
  }

  const pollIntervalMs = Number(process.env.POLL_INTERVAL_MS ?? 5000);
  const maxAttempts = Number(process.env.MAX_POLL_ATTEMPTS ?? 24);

  console.log(
    `[Vouchly] Waiting for human 1-click approval on ${state.poNumber} (polling every ${pollIntervalMs}ms)...`
  );

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));

    const res = await fetch(
      `${VOUCHLY_API_URL}/api/mandates/${encodeURIComponent(state.mandateId)}`,
      {
        headers: {
          Authorization: `Bearer ${VOUCHLY_API_KEY}`,
        },
      }
    );

    if (!res.ok) {
      throw new Error(`Failed to poll mandate (${res.status})`);
    }

    const latest = (await res.json()) as VouchlyMandateResponse;
    console.log(
      `[Vouchly] Poll ${attempt}/${maxAttempts}: ${latest.poNumber} -> ${latest.status}`
    );

    if (latest.status !== "PENDING_APPROVAL") {
      return {
        mandateStatus: latest.status,
        mandateReason:
          latest.status === "APPROVED"
            ? `Approved by ${latest.approvedBy ?? "human approver"}`
            : `Rejected by ${latest.approvedBy ?? "human approver"}`,
      };
    }
  }

  return {
    mandateStatus: "PENDING_APPROVAL",
    executionResult: `Timed out waiting for human approval on ${state.poNumber}.`,
  };
}

async function executeSupplierOrder(
  state: typeof ProcurementState.State
): Promise<Partial<typeof ProcurementState.State>> {
  // Replace this stub with your real supplier checkout / ERP API call.
  const summary = `Placed order ${state.orderId} with ${state.supplierName} for ${state.currency} ${state.amount.toFixed(2)} under approved PO ${state.poNumber}.`;
  console.log(`[Supplier] ${summary}`);
  return { executionResult: summary };
}

async function abortOrder(
  state: typeof ProcurementState.State
): Promise<Partial<typeof ProcurementState.State>> {
  const summary = `Order ${state.orderId} blocked by Vouchly (${state.mandateStatus}): ${state.mandateReason ?? "Policy violation"}`;
  console.log(`[Guardrail] ${summary}`);
  return { executionResult: summary };
}

function routeAfterMandate(state: typeof ProcurementState.State): string {
  if (state.mandateStatus === "APPROVED") return "execute_order";
  if (state.mandateStatus === "PENDING_APPROVAL") return "wait_for_approval";
  return "abort_order";
}

function routeAfterApproval(state: typeof ProcurementState.State): string {
  if (state.mandateStatus === "APPROVED") return "execute_order";
  return "abort_order";
}

const workflow = new StateGraph(ProcurementState)
  .addNode("request_mandate", requestVouchlyMandate)
  .addNode("wait_for_approval", waitForHumanApproval)
  .addNode("execute_order", executeSupplierOrder)
  .addNode("abort_order", abortOrder)
  .addEdge(START, "request_mandate")
  .addConditionalEdges("request_mandate", routeAfterMandate, {
    execute_order: "execute_order",
    wait_for_approval: "wait_for_approval",
    abort_order: "abort_order",
  })
  .addConditionalEdges("wait_for_approval", routeAfterApproval, {
    execute_order: "execute_order",
    abort_order: "abort_order",
  })
  .addEdge("execute_order", END)
  .addEdge("abort_order", END)
  .compile();

async function main() {
  const finalState = await workflow.invoke({
    orderId: process.env.ORDER_ID ?? `ord-${Date.now()}`,
    supplierName: process.env.SUPPLIER_NAME ?? "Bol.com Zakelijk",
    amount: Number(process.env.ORDER_AMOUNT ?? 250),
    currency: process.env.ORDER_CURRENCY ?? "EUR",
    description:
      process.env.ORDER_DESCRIPTION ?? "2x USB-C docking stations for new hires",
  });

  console.log("\nFinal LangGraph state:", JSON.stringify(finalState, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
