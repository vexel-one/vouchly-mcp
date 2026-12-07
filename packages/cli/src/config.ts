import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const DEFAULT_API_URL = "https://api.vouchly.eu";

export interface VouchlyCliConfig {
  apiKey: string;
  apiUrl: string;
}

export function getConfigDir(homeDir: string = os.homedir()): string {
  return path.join(homeDir, ".vouchly");
}

export function getConfigPath(homeDir: string = os.homedir()): string {
  return path.join(getConfigDir(homeDir), "config.json");
}

export async function saveConfig(
  config: VouchlyCliConfig,
  homeDir: string = os.homedir()
): Promise<string> {
  const dir = getConfigDir(homeDir);
  const filePath = getConfigPath(homeDir);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const payload = `${JSON.stringify(
    {
      apiKey: config.apiKey.trim(),
      apiUrl: (config.apiUrl.trim() || DEFAULT_API_URL).replace(/\/+$/, ""),
    },
    null,
    2
  )}\n`;
  await fs.writeFile(filePath, payload, { mode: 0o600, encoding: "utf8" });
  await fs.chmod(filePath, 0o600);
  return filePath;
}

export async function loadConfig(
  homeDir: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env
): Promise<VouchlyCliConfig | null> {
  let fileConfig: Partial<VouchlyCliConfig> = {};
  try {
    const raw = await fs.readFile(getConfigPath(homeDir), "utf8");
    fileConfig = JSON.parse(raw) as Partial<VouchlyCliConfig>;
  } catch {
    // Config file may not exist yet; env vars can still supply credentials
  }

  const apiKey = env.VOUCHLY_API_KEY?.trim() || fileConfig.apiKey?.trim() || "";
  const apiUrl = (
    env.VOUCHLY_API_URL?.trim() ||
    fileConfig.apiUrl?.trim() ||
    DEFAULT_API_URL
  ).replace(/\/+$/, "");

  if (!apiKey) {
    return null;
  }

  return { apiKey, apiUrl };
}

export function getClaudeDesktopConfigPath(
  homeDir: string = os.homedir(),
  platform: NodeJS.Platform = process.platform
): string {
  if (platform === "darwin") {
    return path.join(
      homeDir,
      "Library",
      "Application Support",
      "Claude",
      "claude_desktop_config.json"
    );
  }
  if (platform === "win32") {
    return path.join(
      process.env.APPDATA || path.join(homeDir, "AppData", "Roaming"),
      "Claude",
      "claude_desktop_config.json"
    );
  }
  return path.join(homeDir, ".config", "Claude", "claude_desktop_config.json");
}

export function getCursorMcpConfigPath(cwd: string = process.cwd()): string {
  return path.join(cwd, ".cursor", "mcp.json");
}

export function buildMcpServerEntry(config: VouchlyCliConfig): {
  command: string;
  args: string[];
  env: Record<string, string>;
} {
  const env: Record<string, string> = {
    VOUCHLY_API_KEY: config.apiKey,
  };
  if (config.apiUrl && config.apiUrl !== DEFAULT_API_URL) {
    env.VOUCHLY_API_URL = config.apiUrl;
  }
  return {
    command: "npx",
    args: ["-y", "@vouchly/mcp-server"],
    env,
  };
}

export async function mergeMcpConfigFile(
  filePath: string,
  config: VouchlyCliConfig
): Promise<string> {
  let existing: Record<string, unknown> = {};
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      existing = parsed as Record<string, unknown>;
    }
  } catch {
    // File does not exist yet
  }

  const currentServers =
    existing.mcpServers &&
    typeof existing.mcpServers === "object" &&
    !Array.isArray(existing.mcpServers)
      ? (existing.mcpServers as Record<string, unknown>)
      : {};

  const updated = {
    ...existing,
    mcpServers: {
      ...currentServers,
      vouchly: buildMcpServerEntry(config),
    },
  };

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(updated, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  return filePath;
}
