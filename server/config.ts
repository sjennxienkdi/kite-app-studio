import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
  const u = new URL(baseUrl);
  if (!["http:", "https:"].includes(u.protocol) || u.password || u.username || u.search || u.hash)
    throw new Error("Invalid model URL");
  const models =
    env.KITE_MODELS?.split(",")
      .map((m) => m.trim())
      .filter(Boolean) ?? [];
  return { baseUrl, apiKey: env.OPENAI_API_KEY ?? "", model, models: [...new Set([model, ...models])] };
}
