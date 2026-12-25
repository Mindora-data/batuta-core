import { openAICompatibleEndpoint, resolveMaxTokens } from "@/lib/catalog";
import { apiMessage, type Locale } from "@/lib/i18n";
import { uid } from "@/lib/id";
import { redactSecrets } from "@/lib/redact";
import { localProvidersAllowed, ollamaBaseUrl, ollamaExtraBody } from "@/lib/ollama";
import { localFetch } from "@/lib/ollama-fetch";
import { CompatUrlError, compatServerError, compatUrlMessage, normalizeOpenAIBaseUrl, OPENAI_COMPATIBLE_PROVIDER } from "@/lib/openai-compatible";
import { resolvePublicHttpsBaseUrl } from "@/lib/ssrf-resolve";
import { UnsafeUrlError } from "@/lib/ssrf";
import type { CompletionRequest, CompletionResult, JsonObject, ModelMessage, ToolCall, ToolDef } from "@/lib/types";
import { estimateTokens, messageText, resultText } from "@/lib/usage";

type FetchLike = typeof fetch;

export function parseArgs(raw: unknown): JsonObject {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as JsonObject;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as JsonObject;
    } catch {
      return {};
    }
  }
  return {};
}

function collectToolCalls(parsed: unknown, calls: ToolCall[]): void {
  if (Array.isArray(parsed)) {
    parsed.forEach((item) => collectToolCalls(item, calls));
    return;
  }
  if (!parsed || typeof parsed !== "object") return;
  const record = parsed as Record<string, unknown>;
  if (Array.isArray(record.tool_calls)) {
    record.tool_calls.forEach((item) => collectToolCalls(item, calls));
    return;
  }
  const nested = record.function;
  if (nested && typeof nested === "object") {
    collectToolCalls(nested, calls);
    return;
  }
  const name = record.name ?? record.tool ?? record.action;
  const args = record.arguments ?? record.args ?? record.input ?? {};
  if (typeof name !== "string" || !name.trim()) return;
  if (!args || typeof args !== "object" || Array.isArray(args)) return;
  calls.push({
    id: typeof record.id === "string" && record.id ? record.id : uid("tool"),
    name: name.trim(),
    arguments: args as JsonObject,
  });
}

export function parseJsonToolCalls(text: string): ToolCall[] {
  const candidates: string[] = [];
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text))) {
    candidates.push(match[1]);
  }
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) candidates.push(trimmed);
  const calls: ToolCall[] = [];
  for (const raw of candidates) {
    try {
      collectToolCalls(JSON.parse(raw) as unknown, calls);
    } catch {
      continue;
    }
  }
  return calls;
}

function stripToolJson(text: string): string {
  const withoutFences = text.replace(/```(?:json)?\s*[\s\S]*?```/gi, "").trim();
  if (withoutFences.startsWith("{") || withoutFences.startsWith("[")) return "";
  return withoutFences;
}

function withFallback(text: string, native: ToolCall[], truncated = false): CompletionResult {
  const base: CompletionResult =
    native.length > 0
      ? { text, toolCalls: native }
      : (() => {
          const parsed = parseJsonToolCalls(text);
          if (parsed.length === 0) return { text, toolCalls: [] };
          return { text: stripToolJson(text), toolCalls: parsed };
        })();
  return truncated ? { ...base, truncated: true } : base;
}

function tokenCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

function readCountPair(json: unknown, inputKey: string, outputKey: string, holder: string): { inputTokens: number; outputTokens: number } | null {
  if (!json || typeof json !== "object") return null;
  const bag = (json as Record<string, unknown>)[holder];
  if (!bag || typeof bag !== "object") return null;
  const record = bag as Record<string, unknown>;
  const inputTokens = tokenCount(record[inputKey]);
  const outputTokens = tokenCount(record[outputKey]);
  if (inputTokens === null || outputTokens === null) return null;
  return { inputTokens, outputTokens };
}

function withUsage(
  result: CompletionResult,
  json: unknown,
  messages: ModelMessage[],
  read: (json: unknown) => { inputTokens: number; outputTokens: number } | null,
): CompletionResult {
  const parsed = read(json);
  if (parsed) return { ...result, usage: { ...parsed, estimated: false } };
  return {
    ...result,
    usage: {
      inputTokens: estimateTokens(messageText(messages)),
      outputTokens: estimateTokens(resultText(result)),
      estimated: true,
    },
  };
}

function providerMessage(parsed: unknown, status: number, locale: Locale): string {
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const error = record.error;
    if (typeof error === "string" && error.trim()) return error;
    if (error && typeof error === "object") {
      const message = (error as Record<string, unknown>).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    if (typeof record.message === "string" && record.message.trim()) return record.message;
    if (typeof record.raw === "string" && record.raw.trim()) return record.raw.slice(0, 400);
  }
  return apiMessage(locale, "status", { status });
}

/** Initial try plus two retries. Transient failures only. */
export const PROVIDER_RETRY_ATTEMPTS = 3;
export const PROVIDER_RETRY_BASE_MS = 200;
export const PROVIDER_RETRY_MAX_DELAY_MS = 4_000;
export const PROVIDER_RETRY_MAX_AFTER_MS = 8_000;

export type ProviderRetry = {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  maxAttempts?: number;
};

export function isTransientStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

export function parseRetryAfter(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(PROVIDER_RETRY_MAX_AFTER_MS, Math.round(seconds * 1000));
  const when = Date.parse(trimmed);
  if (!Number.isFinite(when)) return null;
  return Math.min(PROVIDER_RETRY_MAX_AFTER_MS, Math.max(0, when - now));
}

/** Exponential backoff plus jitter. A Retry-After value waits at least that long, capped. */
export function retryDelayMs(attempt: number, retryAfterMs: number | null, random: () => number = Math.random): number {
  const exp = Math.min(PROVIDER_RETRY_MAX_DELAY_MS, PROVIDER_RETRY_BASE_MS * 2 ** Math.max(0, attempt));
  const unit = Math.max(0, Math.min(1, random()));
  const jitter = Math.floor(unit * Math.max(1, Math.round(exp * 0.25)));
  const backoff = Math.min(PROVIDER_RETRY_MAX_DELAY_MS, exp + jitter);
  if (retryAfterMs === null || !Number.isFinite(retryAfterMs)) return backoff;
  return Math.min(PROVIDER_RETRY_MAX_AFTER_MS, Math.max(backoff, Math.max(0, retryAfterMs)));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function retriesExhausted(locale: Locale): Error {
  return new Error(apiMessage(locale, "providerRetries"));
}

async function requestJson(
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  key: string,
  signal: AbortSignal | undefined,
  locale: Locale,
  redirectMode: RequestRedirect = "follow",
  retry: ProviderRetry = {},
): Promise<unknown> {
  const maxAttempts = Math.max(1, Math.min(5, retry.maxAttempts ?? PROVIDER_RETRY_ATTEMPTS));
  const sleep = retry.sleep ?? defaultSleep;
  const random = retry.random ?? Math.random;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal,
        redirect: redirectMode,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      if (redirectMode === "error") {
        const message = error instanceof Error ? error.message : "";
        if (/redirect/i.test(message)) throw new UnsafeUrlError("host");
      }
      if (attempt < maxAttempts - 1) {
        await sleep(retryDelayMs(attempt, null, random));
        continue;
      }
      throw retriesExhausted(locale);
    }
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = { raw: text.slice(0, 500) };
      }
    }
    if (!response.ok) {
      const retryAfter = parseRetryAfter(typeof response.headers?.get === "function" ? response.headers.get("retry-after") : null);
      if (isTransientStatus(response.status) && attempt < maxAttempts - 1) {
        await sleep(retryDelayMs(attempt, retryAfter, random));
        continue;
      }
      if (isTransientStatus(response.status)) throw retriesExhausted(locale);
      throw new Error(redactSecrets(providerMessage(parsed, response.status, locale), [key]));
    }
    return parsed;
  }
  throw retriesExhausted(locale);
}

function openAIMessages(messages: ModelMessage[]): unknown[] {
  return messages.map((message) => {
    if (message.role === "system" || message.role === "user") {
      return { role: message.role, content: message.content };
    }
    if (message.role === "assistant") {
      const payload: Record<string, unknown> = {
        role: "assistant",
        content: message.content || null,
      };
      if (message.toolCalls?.length) {
        payload.tool_calls = message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: {
            name: call.name,
            arguments: JSON.stringify(call.arguments ?? {}),
          },
        }));
      }
      return payload;
    }
    return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  });
}

function openAITools(tools: ToolDef[] | undefined): unknown[] | undefined {
  if (!tools?.length) return undefined;
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function finishReasonOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function withFinish(result: CompletionResult, finishReason: string | undefined, truncated: boolean): CompletionResult {
  if (!finishReason && !truncated) return result;
  return {
    ...result,
    ...(finishReason ? { finishReason } : {}),
    ...(truncated ? { truncated: true } : {}),
  };
}

function parseOpenAI(json: unknown): CompletionResult {
  const data = json as {
    choices?: Array<{
      finish_reason?: string | null;
      message?: {
        content?: string | null;
        tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: unknown } }> | null;
      };
    }>;
  };
  const choice = data.choices?.[0];
  const message = choice?.message;
  const text = typeof message?.content === "string" ? message.content : "";
  const native: ToolCall[] = [];
  (message?.tool_calls ?? []).forEach((call, index) => {
    const name = call.function?.name;
    if (!name) return;
    native.push({
      id: call.id || `call_${index}_${name}`,
      name,
      arguments: parseArgs(call.function?.arguments),
    });
  });
  const finishReason = finishReasonOf(choice?.finish_reason);
  return withFinish(withFallback(text, native), finishReason, finishReason === "length");
}

async function completeOpenAI(
  req: CompletionRequest,
  key: string,
  fetchImpl: FetchLike,
  url: string,
  extraHeaders: Record<string, string>,
  locale: Locale,
  redirectMode: RequestRedirect = "follow",
  retry: ProviderRetry = {},
  local?: { extraBody: Record<string, unknown> },
): Promise<CompletionResult> {
  const tools = openAITools(req.tools);
  const maxTokens = resolveMaxTokens(req.provider, req.model, req.maxTokens);
  const base = {
    model: req.model,
    messages: openAIMessages(req.messages),
    temperature: req.temperature ?? 0.3,
    // Ollama ignores tool_choice (it accepts "auto" without error), so local calls simply omit it.
    ...(tools ? (local ? { tools } : { tools, tool_choice: "auto" }) : {}),
    ...(local?.extraBody ?? {}),
  };
  try {
    const json = await requestJson(
      fetchImpl,
      url,
      { ...(key ? { authorization: `Bearer ${key}` } : {}), "content-type": "application/json", ...extraHeaders },
      { ...base, max_tokens: maxTokens },
      key,
      req.signal,
      locale,
      redirectMode,
      retry,
    );
    return withUsage(parseOpenAI(json), json, req.messages, (value) => readCountPair(value, "prompt_tokens", "completion_tokens", "usage"));
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    if (error instanceof UnsafeUrlError) throw error;
    const message = error instanceof Error ? error.message : "";
    if (!/max_tokens|max_completion_tokens/i.test(message)) throw error;
    const json = await requestJson(
      fetchImpl,
      url,
      { ...(key ? { authorization: `Bearer ${key}` } : {}), "content-type": "application/json", ...extraHeaders },
      { ...base, max_completion_tokens: maxTokens },
      key,
      req.signal,
      locale,
      redirectMode,
      retry,
    );
    return withUsage(parseOpenAI(json), json, req.messages, (value) => readCountPair(value, "prompt_tokens", "completion_tokens", "usage"));
  }
}

function anthropicPayload(messages: ModelMessage[]): { system: string; messages: unknown[] } {
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const rest = messages.filter((message) => message.role !== "system");
  const out: unknown[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const message = rest[index];
    if (message.role === "user") {
      out.push({ role: "user", content: message.content });
      continue;
    }
    if (message.role === "assistant") {
      const content: unknown[] = [];
      if (message.content.trim()) content.push({ type: "text", text: message.content });
      for (const call of message.toolCalls ?? []) {
        content.push({ type: "tool_use", id: call.id, name: call.name, input: call.arguments ?? {} });
      }
      if (content.length === 0) content.push({ type: "text", text: "…" });
      out.push({ role: "assistant", content });
      continue;
    }
    const blocks: unknown[] = [];
    while (index < rest.length && rest[index].role === "tool") {
      const tool = rest[index];
      if (tool.role !== "tool") break;
      blocks.push({ type: "tool_result", tool_use_id: tool.toolCallId, content: tool.content });
      index += 1;
    }
    index -= 1;
    out.push({ role: "user", content: blocks });
  }
  return { system, messages: out };
}

function parseAnthropic(json: unknown): CompletionResult {
  const data = json as {
    stop_reason?: string | null;
    content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: unknown }>;
  };
  let text = "";
  const native: ToolCall[] = [];
  for (const block of data.content ?? []) {
    if (block.type === "text" && typeof block.text === "string") text += block.text;
    if (block.type === "tool_use" && block.name) {
      native.push({
        id: block.id || uid("tool"),
        name: block.name,
        arguments: parseArgs(block.input),
      });
    }
  }
  const finishReason = finishReasonOf(data.stop_reason);
  return withFinish(withFallback(text, native), finishReason, finishReason === "max_tokens");
}

async function completeAnthropic(req: CompletionRequest, key: string, fetchImpl: FetchLike, locale: Locale, retry: ProviderRetry = {}): Promise<CompletionResult> {
  const converted = anthropicPayload(req.messages);
  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: resolveMaxTokens(req.provider, req.model, req.maxTokens),
    temperature: req.temperature ?? 0.3,
    messages: converted.messages,
  };
  if (converted.system) body.system = converted.system;
  if (req.tools?.length) {
    body.tools = req.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));
    body.tool_choice = { type: "auto" };
  }
  const json = await requestJson(
    fetchImpl,
    "https://api.anthropic.com/v1/messages",
    {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body,
    key,
    req.signal,
    locale,
    "follow",
    retry,
  );
  return withUsage(parseAnthropic(json), json, req.messages, (value) => readCountPair(value, "input_tokens", "output_tokens", "usage"));
}

function geminiPayload(messages: ModelMessage[]): { system: string; contents: unknown[] } {
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const rest = messages.filter((message) => message.role !== "system");
  const contents: unknown[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const message = rest[index];
    if (message.role === "user") {
      contents.push({ role: "user", parts: [{ text: message.content }] });
      continue;
    }
    if (message.role === "assistant") {
      const parts: unknown[] = [];
      if (message.content.trim()) parts.push({ text: message.content });
      for (const call of message.toolCalls ?? []) {
        parts.push({ functionCall: { name: call.name, args: call.arguments ?? {} } });
      }
      if (parts.length === 0) parts.push({ text: "…" });
      contents.push({ role: "model", parts });
      continue;
    }
    const parts: unknown[] = [];
    while (index < rest.length && rest[index].role === "tool") {
      const tool = rest[index];
      if (tool.role !== "tool") break;
      let response: unknown = { result: tool.content };
      try {
        const parsed = JSON.parse(tool.content) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) response = parsed;
      } catch {
        response = { result: tool.content };
      }
      parts.push({ functionResponse: { name: tool.name, response } });
      index += 1;
    }
    index -= 1;
    contents.push({ role: "user", parts });
  }
  return { system, contents };
}

function parseGemini(json: unknown): CompletionResult {
  const data = json as {
    candidates?: Array<{
      finishReason?: string | null;
      content?: { parts?: Array<{ text?: string; functionCall?: { name?: string; args?: unknown } }> };
    }>;
  };
  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  let text = "";
  const native: ToolCall[] = [];
  parts.forEach((part, index) => {
    if (typeof part.text === "string") text += part.text;
    if (part.functionCall?.name) {
      native.push({
        id: `gem_${index}_${part.functionCall.name}`,
        name: part.functionCall.name,
        arguments: parseArgs(part.functionCall.args),
      });
    }
  });
  const finishReason = finishReasonOf(candidate?.finishReason);
  return withFinish(withFallback(text, native), finishReason, finishReason === "MAX_TOKENS");
}

async function completeGemini(req: CompletionRequest, key: string, fetchImpl: FetchLike, locale: Locale, retry: ProviderRetry = {}): Promise<CompletionResult> {
  const model = req.model.replace(/^models\//, "");
  const converted = geminiPayload(req.messages);
  const body: Record<string, unknown> = {
    contents: converted.contents,
    generationConfig: {
      temperature: req.temperature ?? 0.3,
      maxOutputTokens: resolveMaxTokens(req.provider, req.model, req.maxTokens),
    },
  };
  if (converted.system) body.systemInstruction = { parts: [{ text: converted.system }] };
  if (req.tools?.length) {
    body.tools = [
      {
        functionDeclarations: req.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        })),
      },
    ];
    body.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const json = await requestJson(
    fetchImpl,
    url,
    { "x-goog-api-key": key, "content-type": "application/json" },
    body,
    key,
    req.signal,
    locale,
    "follow",
    retry,
  );
  return withUsage(parseGemini(json), json, req.messages, (value) => readCountPair(value, "promptTokenCount", "candidatesTokenCount", "usageMetadata"));
}

/** Retries stay inside this call, so a credit hold around one completion is reserved and settled once. */
async function completeOllama(req: CompletionRequest, fetchImpl: FetchLike, locale: Locale, retry: ProviderRetry): Promise<CompletionResult> {
  if (!localProvidersAllowed()) throw new UnsafeUrlError("host");
  if (!req.model.trim()) throw new Error(apiMessage(locale, "missingModel"));
  const base = ollamaBaseUrl();
  // Ollama ignores the Authorization header; a placeholder keeps the shared OpenAI path unchanged.
  // The default fetch gives up after 5 minutes; local models on a CPU can take longer, so they get their own.
  const transport = fetchImpl === fetch ? localFetch() : fetchImpl;
  return completeOpenAI(req, "ollama-local", transport, `${base}/chat/completions`, {}, locale, "error", retry, { extraBody: ollamaExtraBody() });
}

/** OpenAI-compatible open-source server (LM Studio, vLLM, llama.cpp, TGI, lab GPU). API key optional. */
async function completeOpenAICompatible(req: CompletionRequest, fetchImpl: FetchLike, locale: Locale, retry: ProviderRetry): Promise<CompletionResult> {
  if (!req.model.trim()) throw new Error(apiMessage(locale, "missingModel"));
  let base: string;
  try {
    base = normalizeOpenAIBaseUrl(req.baseUrl ?? "");
  } catch (error) {
    throw new Error(compatUrlMessage(error instanceof CompatUrlError ? error.problem : "format", locale));
  }
  if (!localProvidersAllowed()) {
    // Local servers switched off on this machine: only public https endpoints stay reachable.
    const url = new URL(base);
    const host = url.hostname.toLowerCase();
    if (url.protocol === "http:" || host === "localhost" || host === "127.0.0.1" || host === "[::1]") {
      await resolvePublicHttpsBaseUrl(base);
    }
  }
  const key = req.apiKey.trim();
  try {
    return await completeOpenAI(req, key, fetchImpl, base + "/chat/completions", {}, locale, "error", retry, { extraBody: {} });
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error instanceof UnsafeUrlError)) throw error;
    const message = error instanceof Error ? error.message : "";
    if (!message || message === apiMessage(locale, "providerRetries") || message === apiMessage(locale, "providerDown")) {
      throw new Error(
        locale === "en"
          ? "Could not connect to the server at " + base + ". Make sure it is running."
          : "No puedo conectar con el servidor en " + base + ". Comprueba que está arrancado.",
      );
    }
    const status = /(?:error|status) (\d{3})/.exec(message);
    throw new Error(redactSecrets(compatServerError(status ? Number(status[1]) : 0, message, req.model, locale), [key]));
  }
}

export async function complete(req: CompletionRequest, fetchImpl: FetchLike = fetch, locale: Locale = "es", retry: ProviderRetry = {}): Promise<CompletionResult> {
  if (req.provider === "ollama") {
    try {
      // One retry at most: a local model that did not answer will not answer faster on the third try.
      return await completeOllama(req, fetchImpl, locale, { maxAttempts: 2, ...retry });
    } catch (error) {
      if (error instanceof Error && (error.name === "AbortError" || error instanceof UnsafeUrlError)) throw error;
      // Never the paid-provider wording ("no extra charge"): a local model costs nothing.
      const message = error instanceof Error ? error.message : "";
      if (!message || message === apiMessage(locale, "providerRetries") || message === apiMessage(locale, "providerDown")) {
        throw new Error(apiMessage(locale, "localAiDown"));
      }
      throw new Error(message);
    }
  }
  if (req.provider === OPENAI_COMPATIBLE_PROVIDER) {
    return completeOpenAICompatible(req, fetchImpl, locale, { maxAttempts: 2, ...retry });
  }
  const key = req.apiKey.trim();
  if (!key) throw new Error(apiMessage(locale, "missingKey"));
  if (!req.model.trim()) throw new Error(apiMessage(locale, "missingModel"));
  try {
    if (req.provider === "anthropic") return await completeAnthropic(req, key, fetchImpl, locale, retry);
    if (req.provider === "gemini") return await completeGemini(req, key, fetchImpl, locale, retry);
    if (req.provider === "custom") {
      const base = await resolvePublicHttpsBaseUrl(req.baseUrl ?? "");
      return await completeOpenAI(req, key, fetchImpl, `${base}/chat/completions`, {}, locale, "error", retry);
    }
    const compat = openAICompatibleEndpoint(req.provider);
    if (!compat) throw new Error(apiMessage(locale, "unknown"));
    return await completeOpenAI(req, key, fetchImpl, compat.url, compat.headers, locale, "follow", retry);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    if (error instanceof UnsafeUrlError) throw error;
    const message = error instanceof Error ? error.message : apiMessage(locale, "providerDown");
    throw new Error(redactSecrets(message, [key]));
  }
}
