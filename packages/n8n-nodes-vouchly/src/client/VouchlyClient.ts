export const DEFAULT_VOUCHLY_BASE_URL = "https://api.vouchly.eu";

export interface VouchlyClientConfig {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface CreateMandateInput {
  supplier: string;
  amount: number;
  currency?: string;
  description?: string;
  poNumber?: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export interface ListMandatesParams {
  status?: string;
  limit?: number;
}

export interface MandateDecisionResponse {
  mandateId: string;
  poNumber: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REJECTED";
  reason: string;
  [key: string]: unknown;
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
  [key: string]: unknown;
}

export interface ListMandatesResponse {
  mandates: MandateDetailResponse[];
  [key: string]: unknown;
}

export class VouchlyApiError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    errorCode: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "VouchlyApiError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
  }
}

export class VouchlyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: VouchlyClientConfig) {
    this.apiKey = config.apiKey.trim();
    this.baseUrl = (config.baseUrl?.trim() || DEFAULT_VOUCHLY_BASE_URL).replace(
      /\/+$/,
      ""
    );
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<T> {
    if (!this.apiKey) {
      throw new VouchlyApiError(
        401,
        "MissingApiKey",
        "Vouchly API key is required. Configure your Vouchly API credentials."
      );
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers as Record<string, string> | undefined),
    };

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
      const errorCode =
        typeof parsed.error === "string" ? parsed.error : `HTTP_${res.status}`;
      const message =
        typeof parsed.message === "string"
          ? parsed.message
          : `Vouchly API request failed with HTTP ${res.status}`;
      throw new VouchlyApiError(res.status, errorCode, message, parsed.details);
    }

    return parsed as T;
  }

  async createMandate(
    input: CreateMandateInput
  ): Promise<MandateDecisionResponse> {
    const headers: Record<string, string> = {};
    const trimmedKey = input.idempotencyKey?.trim();
    if (trimmedKey) {
      headers["Idempotency-Key"] = trimmedKey;
    }

    const body: Record<string, unknown> = {
      supplierName: input.supplier.trim(),
      amount: input.amount,
      currency: (input.currency?.trim() || "EUR").toUpperCase(),
      description:
        input.description?.trim() || `Purchase order for ${input.supplier.trim()}`,
    };

    if (input.poNumber?.trim()) {
      body.poNumber = input.poNumber.trim();
    }
    if (input.metadata && Object.keys(input.metadata).length > 0) {
      body.metadata = input.metadata;
    }

    return this.request<MandateDecisionResponse>("/api/mandates", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  async getMandate(mandateId: string): Promise<MandateDetailResponse> {
    return this.request<MandateDetailResponse>(
      `/api/mandates/${encodeURIComponent(mandateId.trim())}`,
      { method: "GET" }
    );
  }

  async listMandates(
    params: ListMandatesParams = {}
  ): Promise<ListMandatesResponse> {
    const search = new URLSearchParams();
    if (
      params.status &&
      params.status.toLowerCase() !== "all"
    ) {
      search.set("status", params.status);
    }
    if (params.limit !== undefined && Number.isFinite(params.limit)) {
      search.set("limit", String(Math.max(1, Math.min(100, Math.floor(params.limit)))));
    }

    const qs = search.toString();
    const path = qs ? `/api/mandates?${qs}` : "/api/mandates";
    return this.request<ListMandatesResponse>(path, { method: "GET" });
  }
}
