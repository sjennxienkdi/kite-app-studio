import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { root } from "./paths";

export function loadEnvironment() {
  for (const f of [".env.local", ".env"]) {
    const file = resolve(root, f);
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

export interface Provider {
  baseUrl: string;
  apiKey: string;
  model: string;
  models: string[];
}

export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): Provider | null {
  const baseUrl = env.OPENAI_BASE_URL?.trim().replace(/\/+$/, "");
  const model = env.OPENAI_MODEL?.trim();
  if (!baseUrl || !model) return null;
  // Node's URL errors can include the unredacted input in their stack.
  if (!URL.canParse(baseUrl)) throw new Error("Invalid model URL");
  const u = new URL(baseUrl);
  if (!["http:", "https:"].includes(u.protocol) || u.password || u.username || u.search || u.hash)
    throw new Error("Invalid model URL");
  const models =
    env.KITE_MODELS?.split(",")
      .map((m) => m.trim())
      .filter(Boolean) ?? [];
  return { baseUrl, apiKey: env.OPENAI_API_KEY ?? "", model, models: [...new Set([model, ...models])] };
}

// Read just the provider settings from a runtime mount. Never apply the host's
// PORT, KITE_DATA_DIR, NODE_OPTIONS, or other variables to the container.
export function containerProvider(file = "/run/secrets/kite_model"): Provider | null {
  let input: string;
  try {
    input = readFileSync(file, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    if (!["EACCES", "EPERM", "EISDIR"].includes(code ?? "")) throw error;
    console.warn("模型配置不可读，已使用端侧模式。请检查挂载文件及容器用户的读取权限。");
    return null;
  }
  let provider: Provider | null;
  try {
    provider = providerFromEnv(parseEnv(input));
  } catch {
    console.warn("模型配置格式有误，已使用端侧模式。请检查兼容接口的根地址。");
    return null;
  }
  if (!provider) return null;
  const url = new URL(provider.baseUrl);
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    url.hostname = "host.docker.internal";
    provider.baseUrl = url.toString().replace(/\/+$/, "");
  }
  return provider;
}
