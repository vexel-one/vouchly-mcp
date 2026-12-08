import type {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from "n8n-workflow";
import { NodeConnectionTypes, NodeOperationError } from "n8n-workflow";
import {
  DEFAULT_VOUCHLY_BASE_URL,
  VouchlyApiError,
  VouchlyClient,
} from "../../client/VouchlyClient";

export class Vouchly implements INodeType {
  description: INodeTypeDescription = {
    displayName: "Vouchly",
    name: "vouchly",
    icon: "file:vouchly.svg",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description:
      "Request deterministic pre-purchase spend authorization (mandates), check human approval status, and enforce AI agent budgets with Vouchly.",
    defaults: {
      name: "Vouchly",
    },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    usableAsTool: true,
    credentials: [
      {
        name: "vouchlyApi",
        required: true,
      },
    ],
    properties: [
      {
        displayName: "Resource",
        name: "resource",
        type: "options",
        noDataExpression: true,
        options: [
          {
            name: "Mandate",
            value: "mandate",
            description:
              "Pre-purchase authorization mandates evaluated against company spend limits and supplier whitelists",
          },
        ],
        default: "mandate",
      },
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ["mandate"],
          },
        },
        options: [
          {
            name: "Create / Evaluate",
            value: "create",
            action: "Evaluate a purchase mandate",
            description:
              "Submit a purchase request before spending. Returns APPROVED (with PO number), PENDING_APPROVAL (requires human 1-click approval), or REJECTED.",
          },
          {
            name: "Get",
            value: "get",
            action: "Get a mandate by ID",
            description:
              "Fetch the latest status and details of a purchase mandate by its mandateId (use to poll after PENDING_APPROVAL).",
          },
          {
            name: "List",
            value: "list",
            action: "List recent mandates",
            description:
              "List recent purchase mandates for the workspace, optionally filtered by status.",
          },
        ],
        default: "create",
      },

      // --- Create / Evaluate parameters ---
      {
        displayName: "Supplier",
        name: "supplier",
        type: "string",
        required: true,
        default: "",
        placeholder: "e.g. Bol.com Zakelijk",
        description:
          "Exact vendor or supplier name to evaluate against the workspace supplier whitelist.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },
      {
        displayName: "Amount",
        name: "amount",
        type: "number",
        typeOptions: {
          minValue: 0.01,
          numberPrecision: 2,
        },
        required: true,
        default: 0,
        description:
          "Total purchase amount (positive number) to evaluate against auto-approve and monthly budget limits.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },
      {
        displayName: "Currency",
        name: "currency",
        type: "string",
        default: "EUR",
        placeholder: "EUR",
        description:
          "3-letter ISO 4217 currency code (defaults to EUR).",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },
      {
        displayName: "Description",
        name: "description",
        type: "string",
        default: "",
        placeholder: "e.g. 2x USB-C docking stations for engineering",
        description:
          "Business justification or line-item summary shown to human approvers and synced to Moneybird.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },
      {
        displayName: "PO Number",
        name: "poNumber",
        type: "string",
        default: "",
        placeholder: "Optional external PO reference",
        description:
          "Optional external purchase order reference to attach to the mandate request.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },
      {
        displayName: "Idempotency Key",
        name: "idempotencyKey",
        type: "string",
        default: "",
        placeholder: "e.g. order-2026-0042",
        description:
          "Optional unique key sent as the Idempotency-Key header to prevent duplicate mandates on retries.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },
      {
        displayName: "Metadata (JSON)",
        name: "metadataJson",
        type: "string",
        default: "",
        placeholder: '{"costCenter":"engineering","ticket":"JIRA-42"}',
        description:
          "Optional JSON object string containing custom metadata to include with the mandate request.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["create"],
          },
        },
      },

      // --- Get parameter ---
      {
        displayName: "Mandate ID",
        name: "mandateId",
        type: "string",
        required: true,
        default: "",
        placeholder: "UUID of the mandate returned by Create / Evaluate",
        description:
          "The mandateId UUID returned when the purchase mandate was created.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["get"],
          },
        },
      },

      // --- List parameters ---
      {
        displayName: "Status",
        name: "status",
        type: "options",
        options: [
          { name: "All", value: "all" },
          { name: "Approved", value: "APPROVED" },
          { name: "Pending Approval", value: "PENDING_APPROVAL" },
          { name: "Rejected", value: "REJECTED" },
        ],
        default: "all",
        description: "Filter returned mandates by decision status.",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["list"],
          },
        },
      },
      {
        displayName: "Limit",
        name: "limit",
        type: "number",
        typeOptions: {
          minValue: 1,
          maxValue: 100,
        },
        default: 20,
        description: "Maximum number of recent mandates to return (1–100).",
        displayOptions: {
          show: {
            resource: ["mandate"],
            operation: ["list"],
          },
        },
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const returnData: INodeExecutionData[] = [];

    const credentials = (await this.getCredentials("vouchlyApi")) as {
      apiKey?: string;
      baseUrl?: string;
    };

    const client = new VouchlyClient({
      apiKey: credentials.apiKey ?? "",
      baseUrl: credentials.baseUrl || DEFAULT_VOUCHLY_BASE_URL,
    });

    for (let i = 0; i < items.length; i += 1) {
      try {
        const resource = this.getNodeParameter("resource", i) as string;
        const operation = this.getNodeParameter("operation", i) as string;

        if (resource !== "mandate") {
          throw new NodeOperationError(
            this.getNode(),
            `Unsupported resource: ${resource}`,
            { itemIndex: i }
          );
        }

        if (operation === "create") {
          const supplier = this.getNodeParameter("supplier", i) as string;
          const amount = this.getNodeParameter("amount", i) as number;
          const currency = this.getNodeParameter("currency", i, "EUR") as string;
          const description = this.getNodeParameter("description", i, "") as string;
          const poNumber = this.getNodeParameter("poNumber", i, "") as string;
          const idempotencyKey = this.getNodeParameter(
            "idempotencyKey",
            i,
            ""
          ) as string;
          const metadataJson = this.getNodeParameter(
            "metadataJson",
            i,
            ""
          ) as string;

          let metadata: Record<string, unknown> | undefined;
          if (metadataJson.trim()) {
            let parsed: unknown;
            try {
              parsed = JSON.parse(metadataJson);
            } catch {
              throw new NodeOperationError(
                this.getNode(),
                "Metadata (JSON) must be a valid JSON object string.",
                { itemIndex: i }
              );
            }
            if (
              !parsed ||
              typeof parsed !== "object" ||
              Array.isArray(parsed)
            ) {
              throw new NodeOperationError(
                this.getNode(),
                "Metadata (JSON) must be a JSON object (e.g. {\"costCenter\":\"ops\"}).",
                { itemIndex: i }
              );
            }
            metadata = parsed as Record<string, unknown>;
          }

          const result = await client.createMandate({
            supplier,
            amount,
            currency,
            description: description || undefined,
            poNumber: poNumber || undefined,
            idempotencyKey: idempotencyKey || undefined,
            metadata,
          });

          returnData.push({
            json: result as IDataObject,
            pairedItem: { item: i },
          });
        } else if (operation === "get") {
          const mandateId = this.getNodeParameter("mandateId", i) as string;
          const result = await client.getMandate(mandateId);
          returnData.push({
            json: result as IDataObject,
            pairedItem: { item: i },
          });
        } else if (operation === "list") {
          const status = this.getNodeParameter("status", i, "all") as string;
          const limit = this.getNodeParameter("limit", i, 20) as number;
          const result = await client.listMandates({ status, limit });
          returnData.push({
            json: result as IDataObject,
            pairedItem: { item: i },
          });
        } else {
          throw new NodeOperationError(
            this.getNode(),
            `Unsupported operation: ${operation}`,
            { itemIndex: i }
          );
        }
      } catch (error) {
        if (this.continueOnFail()) {
          const errorPayload: IDataObject =
            error instanceof VouchlyApiError
              ? {
                  error: error.errorCode,
                  statusCode: error.statusCode,
                  message: error.message,
                }
              : {
                  error: error instanceof Error ? error.name : "Error",
                  message:
                    error instanceof Error ? error.message : String(error),
                };

          returnData.push({
            json: errorPayload,
            pairedItem: { item: i },
          });
          continue;
        }

        if (error instanceof NodeOperationError) {
          throw error;
        }

        throw new NodeOperationError(
          this.getNode(),
          error instanceof Error ? error.message : String(error),
          {
            itemIndex: i,
            description:
              error instanceof VouchlyApiError
                ? `HTTP ${error.statusCode} (${error.errorCode})`
                : undefined,
          }
        );
      }
    }

    return [returnData];
  }
}
