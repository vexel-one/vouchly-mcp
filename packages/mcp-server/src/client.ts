import crypto from "node:crypto";

export const DEFAULT_VOUCHLY_API_URL = "https://api.vouchly.eu";

export interface VouchlyClientOptions {
  apiKey?: string;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface RequestMandateParams {
  supplierName: string;
  amount: number;
  currency?: string;
  description: string;
  agentName?: string;
  idempotencyKey?: string;
}

export interface MandateDecisionResponse {
  mandateId: string;
  poNumber: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REJECTED";
  reason: string;
}

export interface MandateDetailResponse {
  mandateId: string;
  poNumber: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REJECTED";
  supplierName: string;
  amount: string;
  currency: string;
  description: string;
  approvedBy: string | null;
  externalAccountingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PolicySummaryResponse {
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

export class VouchlyApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "VouchlyApiError";
    this.status = status;
    this.code = code;
  }
}

export class VouchlyApiClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: VouchlyClientOptions = {}) {
    this.apiKey = options.apiKey?.trim() ?? "";
    this.baseUrl = (options.apiUrl?.trim() || DEFAULT_VOUCHLY_API_URL).replace(
      /\/+$/,
      ""
    );
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  private async requestJson<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ data: T; status: number; headers: Headers }> {
    if (!this.apiKey) {
      throw new VouchlyApiError(
        401,
        "MissingApiKey",
        "VOUCHLY_API_KEY environment variable is required to execute Vouchly tools. Generate an agent API key at https://vouchly.eu/dashboard."
      );
    }

    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.apiKey}`);
    headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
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
          : `Vouchly API request failed with HTTP ${res.status}`;
      throw new VouchlyApiError(res.status, code, message);
    }

    return { data: parsed as T, status: res.status, headers: res.headers };
  }

  async requestPurchaseMandate(params: RequestMandateParams): Promise<{
    mandate: MandateDecisionResponse;
    idempotencyKey: string;
    replayed: boolean;
  }> {
    const idempotencyKey =
      params.idempotencyKey?.trim() || `mcp-${crypto.randomUUID()}`;

    const { data, headers } = await this.requestJson<MandateDecisionResponse>(
      "/api/mandates",
      {
        method: "POST",
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          supplierName: params.supplierName,
          amount: params.amount,
          ...(params.currency ? { currency: params.currency } : {}),
          description: params.description,
          ...(params.agentName ? { agentName: params.agentName } : {}),
        }),
      }
    );

    return {
      mandate: data,
      idempotencyKey,
      replayed: headers.get("idempotency-replayed") === "true",
    };
  }

  async checkMandateStatus(mandateId: string): Promise<MandateDetailResponse> {
    const { data } = await this.requestJson<MandateDetailResponse>(
      `/api/mandates/${encodeURIComponent(mandateId)}`,
      { method: "GET" }
    );
    return data;
  }

  async getSpendPolicy(): Promise<PolicySummaryResponse> {
    const { data } = await this.requestJson<PolicySummaryResponse>(
      "/api/policy/summary",
      { method: "GET" }
    );
    return data;
  }
}
