import { UnsafeUrlError } from "@/lib/ssrf";

type Env = Record<string, string | undefined>;

/**
 * Local-only provider for models served by Ollama on the same machine.
 * Needs no API key, costs nothing, and only accepts loopback http URLs.
 */
export const OLLAMA_PROVIDER = "ollama";
export const OLLAMA_DEFAULT_BASE_URL = "http://localhost:11434/v1";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** True when local loopback Ollama models are allowed on this machine. */
export function localProvidersAllowed(env: Env = process.env as Env): boolean {
  if (env.BATUTA_DISABLE_LOCAL === "1" || env.BATUTA_DISABLE_LOCAL === "true") return false;
  return true;
}

/** Base URL of the local Ollama server. Only loopback http is accepted, never a remote host. */
export function ollamaBaseUrl(env: Env = process.env as Env): string {
  const raw = (env.OLLAMA_BASE_URL?.trim() || OLLAMA_DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UnsafeUrlError("format");
  }
  if (parsed.protocol !== "http:") throw new UnsafeUrlError("https");
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) throw new UnsafeUrlError("host");
  if (parsed.username || parsed.password) throw new UnsafeUrlError("format");
  return raw;
}

/**
 * Extra body fields for Ollama's OpenAI endpoint. Qwen 3.5 and Gemma 4 think before answering by default,
 * which made one turn take over 25 minutes on a CPU in the Phase 0 test, so thinking is off unless
 * OLLAMA_REASONING_EFFORT asks for it ("low", "medium", "high"; "default" leaves the model's own setting).
 */
export function ollamaExtraBody(env: Env = process.env as Env): Record<string, unknown> {
  const effort = env.OLLAMA_REASONING_EFFORT?.trim().toLowerCase() || "none";
  if (effort === "default") return {};
  return { reasoning_effort: effort };
}

/** Ollama's native API root (without /v1), used to list installed models. */
export function ollamaApiRoot(env: Env = process.env as Env): string {
  return ollamaBaseUrl(env).replace(/\/v1$/, "");
}

export type LocalAiStatus = { allowed: boolean; running: boolean; models: string[] };

/** Is Ollama running here, and which models are installed? Never throws. */
export async function localAiStatus(env: Env = process.env as Env, fetchImpl: typeof fetch = fetch): Promise<LocalAiStatus> {
  if (!localProvidersAllowed(env)) return { allowed: false, running: false, models: [] };
  try {
    const response = await fetchImpl(ollamaApiRoot(env) + "/api/tags", { signal: AbortSignal.timeout(2_000), redirect: "error" });
    if (!response.ok) return { allowed: true, running: false, models: [] };
    const data = (await response.json()) as { models?: { name?: unknown; model?: unknown }[] };
    const models = (data.models ?? [])
      .map((item) => String(item.name ?? item.model ?? "").trim())
      .filter((name) => name && !/embed/i.test(name))
      .slice(0, 50);
    return { allowed: true, running: true, models };
  } catch {
    return { allowed: true, running: false, models: [] };
  }
}
