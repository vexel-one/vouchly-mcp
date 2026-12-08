import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VouchlyApiClient } from "../packages/mcp-server/src/client.js";
import {
  createVouchlyMcpServer,
  handleCheckMandateStatus,
  handleGetSpendPolicy,
  handleRequestPurchaseMandate,
} from "../packages/mcp-server/src/server.js";
import { runCli } from "../packages/cli/src/commands.js";
import { getConfigPath, getCursorMcpConfigPath } from "../packages/cli/src/config.js";

describe("@vouchly/mcp-server unit tests", () => {
  it("auto-generates an Idempotency-Key and returns APPROVED guidance on request_purchase_mandate", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe("Bearer vch_live_unit_test");
      expect(headers.get("idempotency-key")).toMatch(/^mcp-[0-9a-f-]{36}$/i);

      return new Response(
        JSON.stringify({
          mandateId: "11111111-1111-4111-8111-111111111111",
          poNumber: "PO-2026-9001",
          status: "APPROVED",
          reason: "Auto-approved within policy limits",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    });

    const client = new VouchlyApiClient({
      apiKey: "vch_live_unit_test",
      apiUrl: "https://api.vouchly.eu",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await handleRequestPurchaseMandate(client, {
      supplierName: "Bol.com Zakelijk",
      amount: 199,
      currency: "EUR",
      description: "Mechanical keyboard",
    });

    expect(result.isError).toBeUndefined();
    const body = JSON.parse(result.content[0].text) as {
      status: string;
      poNumber: string;
      guidance: string;
    };
    expect(body.status).toBe("APPROVED");
    expect(body.poNumber).toBe("PO-2026-9001");
    expect(body.guidance).toContain("proceed");
  });

  it("returns pause-and-poll guidance on PENDING_APPROVAL and polls status via check_mandate_status", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            mandateId: "22222222-2222-4222-8222-222222222222",
            poNumber: "PO-2026-9002",
            status: "PENDING_APPROVAL",
            reason: "Amount exceeds auto-approval limit; human approval required",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            mandateId: "22222222-2222-4222-8222-222222222222",
            poNumber: "PO-2026-9002",
            status: "APPROVED",
            supplierName: "Bol.com Zakelijk",
            amount: "650.00",
            currency: "EUR",
            description: "Monitor",
            approvedBy: "CFO",
            externalAccountingId: null,
            createdAt: "2026-12-06T20:00:00.000Z",
            updatedAt: "2026-12-06T20:05:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const client = new VouchlyApiClient({
      apiKey: "vch_live_unit_test",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const pending = await handleRequestPurchaseMandate(client, {
      supplierName: "Bol.com Zakelijk",
      amount: 650,
      description: "Monitor",
    });
    const pendingBody = JSON.parse(pending.content[0].text) as {
      status: string;
      guidance: string;
    };
    expect(pendingBody.status).toBe("PENDING_APPROVAL");
    expect(pendingBody.guidance).toContain("check_mandate_status");

    const checked = await handleCheckMandateStatus(
      client,
      "22222222-2222-4222-8222-222222222222"
    );
    const checkedBody = JSON.parse(checked.content[0].text) as {
      status: string;
      approvedBy: string;
    };
    expect(checkedBody.status).toBe("APPROVED");
    expect(checkedBody.approvedBy).toBe("CFO");
  });

  it("fetches spend policy via get_spend_policy", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          companyName: "Vexel One BV",
          agentName: "Procurement Bot",
          planTier: "SANDBOX",
          subscriptionStatus: "ACTIVE",
          monthlyMandateCount: 4,
          monthlyMandateLimit: 50,
          currency: "EUR",
          monthlyBudgetLimit: "5000.00",
          monthlyApprovedSpend: "350.00",
          remainingMonthlyBudget: "4650.00",
          maxAutoApproveAmount: "500.00",
          effectiveAutoApproveLimit: "500.00",
          allowedSuppliers: ["Bol.com Zakelijk"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const client = new VouchlyApiClient({
      apiKey: "vch_live_unit_test",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await handleGetSpendPolicy(client);
    const parsed = JSON.parse(res.content[0].text) as {
      planTier: string;
      allowedSuppliers: string[];
    };
    expect(parsed.planTier).toBe("SANDBOX");
    expect(parsed.allowedSuppliers).toEqual(["Bol.com Zakelijk"]);
  });

  it("allows server startup without VOUCHLY_API_KEY and only requires it on tool execution", async () => {
    const client = new VouchlyApiClient({});
    const server = createVouchlyMcpServer(client);
    expect(server).toBeTruthy();

    const res = await handleGetSpendPolicy(client);
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("VOUCHLY_API_KEY");
  });
});

describe("@vouchly/cli unit tests", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("supports init (mode 0600 + Cursor MCP config), status, test, and mandates list", async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "vouchly-cli-home-"));
    const tmpCwd = await fs.mkdtemp(path.join(os.tmpdir(), "vouchly-cli-cwd-"));
    tempDirs.push(tmpHome, tmpCwd);

    const policyPayload = {
      companyName: "Vexel One BV",
      agentName: "CLI Agent",
      planTier: "SANDBOX",
      subscriptionStatus: "ACTIVE",
      monthlyMandateCount: 3,
      monthlyMandateLimit: 50,
      currency: "EUR",
      monthlyBudgetLimit: "5000.00",
      monthlyApprovedSpend: "250.00",
      remainingMonthlyBudget: "4750.00",
      maxAutoApproveAmount: "500.00",
      effectiveAutoApproveLimit: "500.00",
      allowedSuppliers: ["Bol.com Zakelijk"],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/policy/summary")) {
        return new Response(JSON.stringify(policyPayload), { status: 200 });
      }
      if (url.includes("/api/mandates") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            mandateId: "33333333-3333-4333-8333-333333333333",
            poNumber: "PO-2026-7777",
            status: "PENDING_APPROVAL",
            reason: "Amount exceeds auto-approval limit; human approval required",
          }),
          { status: 201 }
        );
      }
      if (url.includes("/api/mandates?limit=")) {
        return new Response(
          JSON.stringify({
            mandates: [
              {
                mandateId: "33333333-3333-4333-8333-333333333333",
                poNumber: "PO-2026-7777",
                status: "PENDING_APPROVAL",
                supplierName: "Bol.com Zakelijk",
                amount: "600.00",
                currency: "EUR",
                description: "Monitor",
                agentName: "CLI Agent",
                createdAt: "2026-12-06T20:00:00.000Z",
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: "NotFound" }), { status: 404 });
    });

    const out: string[] = [];
    const err: string[] = [];
    const io = {
      stdout: (line: string) => out.push(line),
      stderr: (line: string) => err.push(line),
      fetchImpl: fetchMock as unknown as typeof fetch,
      homeDir: tmpHome,
      cwd: tmpCwd,
      env: {},
    };

    // 1. vouchly init
    const initCode = await runCli(
      [
        "init",
        "--api-key",
        "vch_live_cli_secret",
        "--api-url",
        "https://vouchly-staging.up.railway.app",
        "--write-mcp",
        "cursor",
      ],
      io
    );
    expect(initCode).toBe(0);
    expect(err).toEqual([]);

    const stat = await fs.stat(getConfigPath(tmpHome));
    expect(stat.mode & 0o777).toBe(0o600);

    const cursorMcp = JSON.parse(
      await fs.readFile(getCursorMcpConfigPath(tmpCwd), "utf8")
    ) as { mcpServers: { vouchly: { command: string; env: Record<string, string> } } };
    expect(cursorMcp.mcpServers.vouchly.command).toBe("npx");
    expect(cursorMcp.mcpServers.vouchly.env.VOUCHLY_API_KEY).toBe(
      "vch_live_cli_secret"
    );

    // 2. vouchly status
    out.length = 0;
    const statusCode = await runCli(["status"], io);
    expect(statusCode).toBe(0);
    expect(out.join("\n")).toContain("SANDBOX");
    expect(out.join("\n")).toContain("3 / 50 mandates this month");

    // 3. vouchly test
    out.length = 0;
    const testCode = await runCli(
      [
        "test",
        "--supplier",
        "Bol.com Zakelijk",
        "--amount",
        "600",
        "--description",
        "Monitor",
      ],
      io
    );
    expect(testCode).toBe(0);
    expect(out.join("\n")).toContain("PENDING_APPROVAL");
    expect(out.join("\n")).toContain("PO-2026-7777");

    // 4. vouchly mandates list
    out.length = 0;
    const listCode = await runCli(["mandates", "list", "--limit", "10"], io);
    expect(listCode).toBe(0);
    expect(out.join("\n")).toContain("PO-2026-7777");
    expect(out.join("\n")).toContain("Bol.com Zakelijk");
  });
});
