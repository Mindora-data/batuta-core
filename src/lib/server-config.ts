import type { CatalogProviderId, PublishFlags, ServerKeyFlags } from "@/lib/types";
import { CATALOG_IDS } from "@/lib/types";

export type { ServerKeyFlags };

export type Env = Record<string, string | undefined>;

const ENV_NAMES: Record<CatalogProviderId, string[]> = {
  openai: ["OPENAI_API_KEY"],
  anthropic: ["ANTHROPIC_API_KEY"],
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  qwen: ["QWEN_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEY"],
  mistral: ["MISTRAL_API_KEY"],
  xai: ["XAI_API_KEY"],
  groq: ["GROQ_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
};

export function readServerKey(provider: CatalogProviderId, env: Env): string | null {
  for (const name of ENV_NAMES[provider]) {
    const value = env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

export function serverKeyFlags(env: Env): ServerKeyFlags {
  const flags = {} as ServerKeyFlags;
  for (const id of CATALOG_IDS) flags[id] = Boolean(readServerKey(id, env));
  return flags;
}

export function anyServerKey(env: Env): boolean {
  return Object.values(serverKeyFlags(env)).some(Boolean);
}

export function allowClientKeys(env: Env): boolean {
  const raw = env.ALLOW_CLIENT_KEYS?.trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "yes") return true;
  if (raw === "0" || raw === "false" || raw === "no") return false;
  return !anyServerKey(env);
}

export function authEnabled(env: Env): boolean {
  return Boolean(env.APP_PASSWORD?.trim());
}

export function publishFlags(env: Env): PublishFlags {
  return {
    github: Boolean(env.GITHUB_TOKEN?.trim()),
    vercel: Boolean(env.VERCEL_TOKEN?.trim()),
  };
}
