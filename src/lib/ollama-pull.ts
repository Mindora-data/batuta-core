import { localProvidersAllowed, ollamaApiRoot } from "@/lib/ollama";
import { UnsafeUrlError } from "@/lib/ssrf";

type Env = Record<string, string | undefined>;

export type RecommendedOllamaModel = {
  id: string;
  tag: "recommended" | "light";
};

export const RECOMMENDED_OLLAMA_MODELS: readonly RecommendedOllamaModel[] = [
  { id: "qwen3.5:9b", tag: "recommended" },
  { id: "gemma4:e4b", tag: "light" },
];

/**
 * Strict allowlist for Ollama model names (e.g. "qwen3.5:9b", "gemma4:e4b", "library/llama3.2:3b").
 * Rejects URLs, path traversal, whitespace, and control characters.
 */
const OLLAMA_MODEL_NAME_RE = /^[a-z0-9][a-z0-9._:/-]{0,80}$/;

export function normalizeOllamaModelName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (!OLLAMA_MODEL_NAME_RE.test(trimmed)) return null;
  if (trimmed.includes("..") || trimmed.includes("//") || trimmed.includes("://")) return null;
  if (trimmed.startsWith("/") || trimmed.endsWith("/") || trimmed.endsWith(":")) return null;
  if (/^(https?|file|ftp):/.test(trimmed)) return null;
  return trimmed;
}

export function isModelInstalled(installedModels: readonly string[], modelId: string): boolean {
  const target = modelId.trim().toLowerCase();
  if (!target) return false;
  return installedModels.some((entry) => {
    const normalized = entry.trim().toLowerCase();
    return normalized === target || (!target.includes(":") && normalized === `${target}:latest`);
  });
}

export type PullProgressEvent = {
  status: string;
  completed?: number;
  total?: number;
  percent?: number;
  error?: string;
  done: boolean;
};

export function parsePullProgressLine(line: string): PullProgressEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(trimmed) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    parsed = value as Record<string, unknown>;
  } catch {
    return null;
  }

  if (typeof parsed.error === "string" && parsed.error.trim()) {
    return { status: "error", error: parsed.error.trim(), done: true };
  }

  const status = typeof parsed.status === "string" && parsed.status.trim() ? parsed.status.trim() : "downloading";
  const completed = typeof parsed.completed === "number" && Number.isFinite(parsed.completed) ? parsed.completed : undefined;
  const total = typeof parsed.total === "number" && Number.isFinite(parsed.total) && parsed.total > 0 ? parsed.total : undefined;
  const percent =
    completed !== undefined && total !== undefined
      ? Math.max(0, Math.min(100, Math.round((completed / total) * 100)))
      : status === "success"
        ? 100
        : undefined;

  return {
    status,
    ...(completed !== undefined ? { completed } : {}),
    ...(total !== undefined ? { total } : {}),
    ...(percent !== undefined ? { percent } : {}),
    done: status === "success",
  };
}

export async function handleOllamaPullRequest(
  request: Request,
  deps?: { env?: Env; fetchImpl?: typeof fetch },
): Promise<Response> {
  const env = deps?.env ?? (process.env as Env);
  const fetchImpl = deps?.fetchImpl ?? fetch;

  if (!localProvidersAllowed(env)) {
    return Response.json({ error: "Local Ollama models are disabled." }, { status: 403, headers: { "cache-control": "no-store" } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const rawModel = body && typeof body === "object" && !Array.isArray(body) ? (body as { model?: unknown }).model : undefined;
  const model = normalizeOllamaModelName(rawModel);
  if (!model) {
    return Response.json(
      { error: "Invalid Ollama model name. Use a name like qwen3.5:9b or gemma4:e4b." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  let apiRoot: string;
  try {
    apiRoot = ollamaApiRoot(env);
  } catch (err) {
    const message = err instanceof UnsafeUrlError ? "Ollama base URL must be a local loopback http URL." : "Invalid Ollama configuration.";
    return Response.json({ error: message }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  let upstream: Response;
  try {
    upstream = await fetchImpl(`${apiRoot}/api/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: model, stream: true }),
      redirect: "error",
      signal: request.signal,
    });
  } catch {
    return Response.json(
      { error: "Could not reach Ollama on localhost:11434. Make sure Ollama is running." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }

  if (!upstream.ok) {
    const detail = (await upstream.text().catch(() => "")).trim().slice(0, 300);
    return Response.json(
      { error: detail || `Ollama responded with status ${upstream.status}.` },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }

  if (!upstream.body) {
    return Response.json({ status: "success", model }, { status: 200, headers: { "cache-control": "no-store" } });
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
