import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from "n8n-workflow";

export class VouchlyApi implements ICredentialType {
  name = "vouchlyApi";
  displayName = "Vouchly API";
  documentationUrl = "https://vouchly.eu/docs";

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: {
        password: true,
      },
      default: "",
      required: true,
      placeholder: "vch_live_...",
      description:
        "Your Vouchly agent API key from https://vouchly.eu/dashboard (Agents & Integrations tab).",
    },
    {
      displayName: "Base URL",
      name: "baseUrl",
      type: "string",
      default: "https://api.vouchly.eu",
      description:
        "Vouchly API base URL. Keep https://api.vouchly.eu for production, or set a staging/custom URL (e.g. https://staging-api.vouchly.eu).",
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: {
      headers: {
        Authorization: "=Bearer {{$credentials.apiKey}}",
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: "={{$credentials.baseUrl}}",
      url: "/api/mandates",
      qs: {
        limit: 1,
      },
    },
  };
}
