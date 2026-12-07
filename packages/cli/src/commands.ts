import crypto from "node:crypto";
import os from "node:os";
import readline from "node:readline/promises";
import {
  DEFAULT_API_URL,
  type VouchlyCliConfig,
  getClaudeDesktopConfigPath,
  getCursorMcpConfigPath,
  loadConfig,
  mergeMcpConfigFile,
  saveConfig,
} from "./config.js";

export interface CliIo {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  prompt?: (question: string) => Promise<string>;
  fetchImpl?: typeof fetch;
  homeDir?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

interface PolicySummary {
  companyName: string;
  agentName: string;
  planTier: string;
  subscriptionStatus: string;
  monthlyMandateCount: number;
  monthlyMandateLimit: number | null;
  currency: string;
  monthlyBudgetLimit: string;
  monthlyApprovedSpend: string;
  remainingMonthlyBudget: string;
  maxAutoApproveAmount: string;
  effectiveAutoApproveLimit: string;
  allowedSuppliers: string[];
}

interface MandateDecision {
  mandateId: string;
  poNumber: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REJECTED";
  reason: string;
}

interface MandateListItem {
  mandateId: string;
  poNumber: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REJECTED";
  supplierName: string;
  amount: string;
  currency: string;
  description: string;
  agentName: string;
  createdAt: string;
}

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? "";
    if (token.startsWith("--")) {
      const stripped = token.slice(2);
      const eqIndex = stripped.indexOf("=");
      if (eqIndex !== -1) {
        flags[stripped.slice(0, eqIndex)] = stripped.slice(eqIndex + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[stripped] = next;
          i += 1;
        } else {
          flags[stripped] = true;
        }
      }
    } else if (token === "-h") {
      flags.help = true;
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

async function apiRequest<T>(
  config: VouchlyCliConfig,
  path: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${config.apiKey}`);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetchImpl(`${config.apiUrl}${path}`, {
    ...init,
    headers,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    const code =
      typeof parsed.error === "string" ? parsed.error : `HTTP_${res.status}`;
    const message =
      typeof parsed.message === "string"
        ? parsed.message
        : `Request failed with HTTP ${res.status}`;
    throw new Error(`${code} (HTTP ${res.status}): ${message}`);
  }

  return parsed as T;
}

function printHelp(stdout: (line: string) => void): void {
  stdout(
    [
      "Vouchly CLI — Deterministic Financial Guardrails for AI Agents",
      "",
      "Usage:",
      "  vouchly init [--api-key <key>] [--api-url <url>] [--write-mcp claude|cursor|none]",
      "  vouchly status",
      "  vouchly test --supplier <name> --amount <number> --description <text> [--currency EUR]",
      "  vouchly mandates list [--limit 20] [--status APPROVED|PENDING_APPROVAL|REJECTED]",
      "  vouchly --help",
    ].join("\n")
  );
}

async function defaultPrompt(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

export async function runCli(
  argv: string[],
  io: CliIo = {
    stdout: (line) => process.stdout.write(`${line}\n`),
    stderr: (line) => process.stderr.write(`${line}\n`),
  }
): Promise<number> {
  const { positionals, flags } = parseArgs(argv);
  const command = positionals[0];
  const fetchImpl = io.fetchImpl ?? globalThis.fetch;
  const homeDir = io.homeDir ?? os.homedir();
  const cwd = io.cwd ?? process.cwd();
  const env = io.env ?? process.env;
  const prompt = io.prompt ?? defaultPrompt;

  if (!command || command === "help" || flags.help === true) {
    printHelp(io.stdout);
    return 0;
  }

  try {
    if (command === "init") {
      let apiKey =
        typeof flags["api-key"] === "string" ? flags["api-key"].trim() : "";
      let apiUrl =
        typeof flags["api-url"] === "string" ? flags["api-url"].trim() : "";

      if (!apiKey) {
        apiKey = await prompt("Enter your VOUCHLY_API_KEY (vch_live_...): ");
      }
      if (!apiKey) {
        io.stderr("Error: VOUCHLY_API_KEY cannot be empty.");
        return 1;
      }

      if (!apiUrl && typeof flags["api-key"] !== "string") {
        const enteredUrl = await prompt(
          `Vouchly API URL [${DEFAULT_API_URL}]: `
        );
        apiUrl = enteredUrl || DEFAULT_API_URL;
      } else if (!apiUrl) {
        apiUrl = DEFAULT_API_URL;
      }

      const config: VouchlyCliConfig = {
        apiKey,
        apiUrl: apiUrl.replace(/\/+$/, ""),
      };

      const summary = await apiRequest<PolicySummary>(
        config,
        "/api/policy/summary",
        { method: "GET" },
        fetchImpl
      );

      const savedPath = await saveConfig(config, homeDir);
      io.stdout(
        `✓ Connected to ${summary.companyName} (${summary.planTier} · agent: ${summary.agentName})`
      );
      io.stdout(`✓ Saved credentials to ${savedPath} (mode 0600)`);

      let mcpTarget =
        typeof flags["write-mcp"] === "string"
          ? flags["write-mcp"].trim().toLowerCase()
          : "";

      if (!mcpTarget && typeof flags["api-key"] !== "string") {
        mcpTarget = (
          await prompt(
            "Configure @vouchly/mcp-server for [claude / cursor / none] (default: none): "
          )
        ).toLowerCase();
      }

      if (mcpTarget === "claude") {
        const targetPath = getClaudeDesktopConfigPath(homeDir);
        await mergeMcpConfigFile(targetPath, config);
        io.stdout(`✓ Updated Claude Desktop MCP config at ${targetPath}`);
      } else if (mcpTarget === "cursor") {
        const targetPath = getCursorMcpConfigPath(cwd);
        await mergeMcpConfigFile(targetPath, config);
        io.stdout(`✓ Updated Cursor MCP config at ${targetPath}`);
      }

      return 0;
    }

    const config = await loadConfig(homeDir, env);
    if (!config) {
      io.stderr(
        "Not configured. Run `vouchly init` or set VOUCHLY_API_KEY in your environment."
      );
      return 1;
    }

    if (command === "status") {
      const summary = await apiRequest<PolicySummary>(
        config,
        "/api/policy/summary",
        { method: "GET" },
        fetchImpl
      );

      const quotaLine =
        summary.monthlyMandateLimit !== null
          ? `${summary.monthlyMandateCount} / ${summary.monthlyMandateLimit} mandates this month`
          : `${summary.monthlyMandateCount} mandates this month (unlimited)`;

      io.stdout(`Workspace:          ${summary.companyName}`);
      io.stdout(`Agent:              ${summary.agentName}`);
      io.stdout(`API Endpoint:       ${config.apiUrl} (connected)`);
      io.stdout(
        `Plan Tier:          ${summary.planTier} (${summary.subscriptionStatus})`
      );
      io.stdout(`Monthly Quota:      ${quotaLine}`);
      io.stdout(
        `Auto-Approve Limit: ${summary.currency} ${summary.effectiveAutoApproveLimit}`
      );
      io.stdout(
        `Monthly Budget:     ${summary.currency} ${summary.monthlyApprovedSpend} / ${summary.monthlyBudgetLimit} (remaining: ${summary.currency} ${summary.remainingMonthlyBudget})`
      );
      io.stdout(
        `Allowed Suppliers:  ${summary.allowedSuppliers.length > 0 ? summary.allowedSuppliers.join(", ") : "(none configured)"}`
      );
      return 0;
    }

    if (command === "test") {
      const supplierName =
        typeof flags.supplier === "string" ? flags.supplier.trim() : "";
      const rawAmount =
        typeof flags.amount === "string" ? flags.amount.trim() : "";
      const description =
        typeof flags.description === "string" ? flags.description.trim() : "";
      const currency =
        typeof flags.currency === "string"
          ? flags.currency.trim().toUpperCase()
          : "EUR";
      const agentName =
        typeof flags["agent-name"] === "string"
          ? flags["agent-name"].trim()
          : undefined;
      const idempotencyKey =
        typeof flags["idempotency-key"] === "string"
          ? flags["idempotency-key"].trim()
          : `cli-${crypto.randomUUID()}`;

      const amount = Number.parseFloat(rawAmount);
      if (!supplierName || !Number.isFinite(amount) || amount <= 0 || !description) {
        io.stderr(
          "Usage: vouchly test --supplier <name> --amount <number> --description <text> [--currency EUR]"
        );
        return 1;
      }

      const result = await apiRequest<MandateDecision>(
        config,
        "/api/mandates",
        {
          method: "POST",
          headers: { "Idempotency-Key": idempotencyKey },
          body: JSON.stringify({
            supplierName,
            amount,
            currency,
            description,
            ...(agentName ? { agentName } : {}),
          }),
        },
        fetchImpl
      );

      io.stdout(`Decision:   ${result.status}`);
      io.stdout(`PO Number:  ${result.poNumber}`);
      io.stdout(`Mandate ID: ${result.mandateId}`);
      io.stdout(`Reason:     ${result.reason}`);
      return 0;
    }

    if (command === "mandates" && positionals[1] === "list") {
      const limit =
        typeof flags.limit === "string" ? flags.limit.trim() : "20";
      const status =
        typeof flags.status === "string" ? flags.status.trim().toUpperCase() : "";

      const qs = new URLSearchParams({ limit });
      if (status) {
        qs.set("status", status);
      }

      const { mandates } = await apiRequest<{ mandates: MandateListItem[] }>(
        config,
        `/api/mandates?${qs.toString()}`,
        { method: "GET" },
        fetchImpl
      );

      if (mandates.length === 0) {
        io.stdout("No mandates found.");
        return 0;
      }

      io.stdout(
        "PO NUMBER     STATUS            AMOUNT       SUPPLIER                 AGENT"
      );
      for (const m of mandates) {
        const po = m.poNumber.padEnd(13);
        const st = m.status.padEnd(17);
        const amt = `${m.currency} ${m.amount}`.padEnd(12);
        const sup = m.supplierName.slice(0, 23).padEnd(24);
        io.stdout(`${po} ${st} ${amt} ${sup} ${m.agentName}`);
      }
      return 0;
    }

    io.stderr(`Unknown command: ${argv.join(" ")}`);
    printHelp(io.stderr);
    return 1;
  } catch (err) {
    io.stderr(err instanceof Error ? err.message : String(err));
    return 1;
  }
}
