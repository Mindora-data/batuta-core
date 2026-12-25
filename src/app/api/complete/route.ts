import { isRecord, parseMessages, parseTools } from "@/lib/complete-body";
import { apiMessage, localeFromHeader } from "@/lib/i18n";
import { localProvidersAllowed } from "@/lib/ollama";
import { complete } from "@/lib/providers";
import { redactSecrets } from "@/lib/redact";
import { readServerKey } from "@/lib/server-config";
import { isCatalogProvider, type ProviderId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_PROVIDERS = new Set<string>([
  "ollama",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "qwen",
  "deepseek",
  "mistral",
  "xai",
  "groq",
  "custom",
  "openai-compatible",
]);

export async function POST(request: Request) {
  const locale = localeFromHeader(request.headers.get("accept-language"));
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: apiMessage(locale, "badJson") }, { status: 400 });
  }
  if (!isRecord(body)) {
    return Response.json({ error: apiMessage(locale, "badShape") }, { status: 400 });
  }
  const provider = typeof body.provider === "string" ? body.provider.trim() : "";
  if (!ALLOWED_PROVIDERS.has(provider)) {
    return Response.json({ error: apiMessage(locale, "unknownProvider") }, { status: 400 });
  }
  if (provider === "ollama" && !localProvidersAllowed()) {
    return Response.json({ error: apiMessage(locale, "unknownProvider") }, { status: 400 });
  }
  const model = typeof body.model === "string" ? body.model.trim() : "";
  if (!model) {
    return Response.json({ error: apiMessage(locale, "missingModel") }, { status: 400 });
  }
  const clientKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  const envKey = isCatalogProvider(provider) ? (readServerKey(provider, process.env) ?? "") : "";
  // OpenAI-compatible open-source servers (LM Studio, vLLM, llama.cpp…) often need no key.
  const keyOptional = provider === "ollama" || provider === "openai-compatible";
  const apiKey = provider === "ollama" ? "" : clientKey || envKey;
  if (!keyOptional && !apiKey) {
    return Response.json({ error: apiMessage(locale, "missingKey") }, { status: 400 });
  }
  const messages = parseMessages(body.messages);
  const tools = parseTools(body.tools);
  if (!messages || tools === null) {
    return Response.json({ error: apiMessage(locale, "badShape") }, { status: 400 });
  }
  const temperature = typeof body.temperature === "number" && Number.isFinite(body.temperature) ? body.temperature : undefined;
  const maxTokens = typeof body.maxTokens === "number" && Number.isFinite(body.maxTokens) ? body.maxTokens : undefined;
  try {
    const result = await complete(
      {
        provider: provider as ProviderId,
        model,
        apiKey,
        ...(typeof body.baseUrl === "string" && body.baseUrl.trim() ? { baseUrl: body.baseUrl.trim() } : {}),
        messages,
        ...(tools ? { tools } : {}),
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        signal: request.signal,
      },
      fetch,
      locale,
    );
    return Response.json(result);
  } catch (error) {
    const raw = error instanceof Error ? error.message : apiMessage(locale, "unknown");
    return Response.json({ error: redactSecrets(raw, [apiKey]) }, { status: 502 });
  }
}
