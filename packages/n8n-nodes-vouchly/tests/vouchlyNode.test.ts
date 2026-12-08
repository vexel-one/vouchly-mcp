import fs from "node:fs";
import path from "node:path";
import type { IExecuteFunctions, INode } from "n8n-workflow";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VouchlyApi } from "../src/credentials/VouchlyApi.credentials";
import { Vouchly } from "../src/nodes/Vouchly/Vouchly.node";

function createMockExecuteFunctions(options: {
  params: Record<string, unknown>;
  credentials?: { apiKey?: string; baseUrl?: string };
  continueOnFail?: boolean;
}): IExecuteFunctions {
  const mockNode: INode = {
    id: "node-1",
    name: "Vouchly",
    type: "n8n-nodes-vouchly.vouchly",
    typeVersion: 1,
    position: [0, 0],
    parameters: {},
  };

  return {
    getInputData: () => [{ json: {} }],
    getCredentials: vi.fn().mockResolvedValue(
      options.credentials ?? {
        apiKey: "vch_live_test_secret_key",
        baseUrl: "https://api.vouchly.eu/",
      }
    ),
    getNodeParameter: vi.fn(
      (name: string, _itemIndex: number, fallback?: unknown) => {
        if (name in options.params) {
          return options.params[name];
        }
        return fallback;
      }
    ),
    continueOnFail: () => Boolean(options.continueOnFail),
    getNode: () => mockNode,
  } as unknown as IExecuteFunctions;
}

describe("n8n-nodes-vouchly", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes usableAsTool=true, valid n8n manifest paths in package.json, and VouchlyApi credential config", () => {
    const node = new Vouchly();
    expect(node.description.usableAsTool).toBe(true);
    expect(node.description.name).toBe("vouchly");
    expect(node.description.credentials).toEqual([
      { name: "vouchlyApi", required: true },
    ]);

    const pkgPath = path.resolve(__dirname, "..", "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      name: string;
      keywords: string[];
      n8n: {
        n8nNodesApiVersion: number;
        credentials: string[];
        nodes: string[];
      };
    };

    expect(pkg.name).toBe("n8n-nodes-vouchly");
    expect(pkg.keywords).toContain("n8n-community-node-package");
    expect(pkg.n8n.n8nNodesApiVersion).toBe(1);
    expect(pkg.n8n.credentials).toContain(
      "dist/credentials/VouchlyApi.credentials.js"
    );
    expect(pkg.n8n.nodes).toContain("dist/nodes/Vouchly/Vouchly.node.js");

    const cred = new VouchlyApi();
    expect(cred.name).toBe("vouchlyApi");
    expect(cred.displayName).toBe("Vouchly API");
    expect(cred.documentationUrl).toBe("https://vouchly.eu/docs");
    expect(cred.authenticate.properties.headers?.Authorization).toBe(
      "=Bearer {{$credentials.apiKey}}"
    );
    expect(cred.test.request.url).toBe("/api/mandates");
    expect(cred.test.request.qs).toEqual({ limit: 1 });
  });

  it("executes create operation with Authorization Bearer, Idempotency-Key, and JSON payload", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          mandateId: "11111111-1111-4111-8111-111111111111",
          poNumber: "PO-2026-8821",
          status: "APPROVED",
          reason: "Auto-approved within policy limits",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    );

    const node = new Vouchly();
    const ctx = createMockExecuteFunctions({
      params: {
        resource: "mandate",
        operation: "create",
        supplier: "Bol.com Zakelijk",
        amount: 249.5,
        currency: "EUR",
        description: "2x USB-C docking stations",
        poNumber: "EXT-PO-9",
        idempotencyKey: "order-2026-0042",
        metadataJson: '{"costCenter":"engineering"}',
      },
    });

    const result = await node.execute.call(ctx);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.vouchly.eu/api/mandates");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer vch_live_test_secret_key");
    expect(headers["Idempotency-Key"]).toBe("order-2026-0042");
    expect(headers["Content-Type"]).toBe("application/json");

    const parsedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(parsedBody).toEqual({
      supplierName: "Bol.com Zakelijk",
      amount: 249.5,
      currency: "EUR",
      description: "2x USB-C docking stations",
      poNumber: "EXT-PO-9",
      metadata: { costCenter: "engineering" },
    });

    expect(result[0]?.[0]?.json).toMatchObject({
      mandateId: "11111111-1111-4111-8111-111111111111",
      poNumber: "PO-2026-8821",
      status: "APPROVED",
    });
  });

  it("executes get operation with URL-encoded mandateId", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          mandateId: "22222222-2222-4222-8222-222222222222",
          poNumber: "PO-2026-9901",
          status: "PENDING_APPROVAL",
          supplierName: "Sligro",
          amount: "850.00",
          currency: "EUR",
          description: "Catering supplies",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const node = new Vouchly();
    const ctx = createMockExecuteFunctions({
      params: {
        resource: "mandate",
        operation: "get",
        mandateId: "22222222-2222-4222-8222-222222222222",
      },
    });

    const result = await node.execute.call(ctx);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.vouchly.eu/api/mandates/22222222-2222-4222-8222-222222222222"
    );
    expect(init.method).toBe("GET");
    expect(result[0]?.[0]?.json).toMatchObject({
      status: "PENDING_APPROVAL",
      poNumber: "PO-2026-9901",
    });
  });

  it("executes list operation with status and limit query params", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          mandates: [{ mandateId: "m-1", status: "APPROVED" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const node = new Vouchly();
    const ctx = createMockExecuteFunctions({
      params: {
        resource: "mandate",
        operation: "list",
        status: "APPROVED",
        limit: 10,
      },
    });

    const result = await node.execute.call(ctx);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.vouchly.eu/api/mandates?status=APPROVED&limit=10");
    expect(init.method).toBe("GET");
    expect(result[0]?.[0]?.json).toEqual({
      mandates: [{ mandateId: "m-1", status: "APPROVED" }],
    });
  });

  it("handles 403 and 429 API errors gracefully when continueOnFail() is enabled", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "PlanUpgradeRequired",
            message: "Upgrade required for this feature",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "TooManyRequests",
            message: "Rate limit exceeded",
          }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        )
      );

    const node = new Vouchly();

    const ctx403 = createMockExecuteFunctions({
      params: {
        resource: "mandate",
        operation: "create",
        supplier: "Bol.com",
        amount: 100,
      },
      continueOnFail: true,
    });
    const res403 = await node.execute.call(ctx403);
    expect(res403[0]?.[0]?.json).toEqual({
      error: "PlanUpgradeRequired",
      statusCode: 403,
      message: "Upgrade required for this feature",
    });

    const ctx429 = createMockExecuteFunctions({
      params: {
        resource: "mandate",
        operation: "list",
        status: "all",
        limit: 20,
      },
      continueOnFail: true,
    });
    const res429 = await node.execute.call(ctx429);
    expect(res429[0]?.[0]?.json).toEqual({
      error: "TooManyRequests",
      statusCode: 429,
      message: "Rate limit exceeded",
    });
  });
});
