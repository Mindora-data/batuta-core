import { hasBillablePrice } from "@/lib/pricing";
import type { CatalogProviderId, ProviderAccount, ProviderId, SecretMap, ServerKeyFlags } from "@/lib/types";
import { CATALOG_IDS, isCatalogProvider } from "@/lib/types";

export type CatalogModel = { id: string; label: string };

export type CatalogEntry = {
  id: CatalogProviderId;
  label: string;
  hint: string;
  models: CatalogModel[];
  transport: "openai" | "anthropic" | "gemini";
  baseUrl?: string;
};

export const CATALOG: CatalogEntry[] = [
  {
    id: "openai",
    label: "OpenAI",
    hint: "GPT-4.1, GPT-4.1 mini, GPT-4o",
    transport: "openai",
    baseUrl: "https://api.openai.com/v1",
    models: [
      { id: "gpt-4.1", label: "GPT-4.1" },
      { id: "gpt-4.1-mini", label: "GPT-4.1 mini" },
      { id: "gpt-4o", label: "GPT-4o" },
      { id: "gpt-4o-mini", label: "GPT-4o mini" },
    ],
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    hint: "Claude Sonnet 4, Claude Opus 4, Claude Haiku 4.5",
    transport: "anthropic",
    models: [
      { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4" },
      { id: "claude-opus-4-20250514", label: "Claude Opus 4" },
      { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
      { id: "claude-3-5-haiku-latest", label: "Claude Haiku 3.5" },
    ],
  },
  {
    id: "gemini",
    label: "Google Gemini",
    hint: "Gemini 2.5 Pro, Gemini 2.5 Flash",
    transport: "gemini",
    models: [
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    ],
  },
  {
    id: "qwen",
    label: "Qwen (DashScope)",
    hint: "qwen-max, qwen-plus, qwen3-coder-plus",
    transport: "openai",
    baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    models: [
      { id: "qwen-max", label: "qwen-max" },
      { id: "qwen-plus", label: "qwen-plus" },
      { id: "qwen-turbo", label: "qwen-turbo" },
      { id: "qwen3-coder-plus", label: "qwen3-coder-plus" },
    ],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    hint: "deepseek-chat, deepseek-reasoner",
    transport: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    models: [
      { id: "deepseek-chat", label: "deepseek-chat" },
      { id: "deepseek-reasoner", label: "deepseek-reasoner" },
    ],
  },
  {
    id: "mistral",
    label: "Mistral",
    hint: "mistral-large-latest, codestral-latest",
    transport: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    models: [
      { id: "mistral-large-latest", label: "mistral-large-latest" },
      { id: "mistral-small-latest", label: "mistral-small-latest" },
      { id: "codestral-latest", label: "codestral-latest" },
    ],
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    hint: "grok-3, grok-3-mini",
    transport: "openai",
    baseUrl: "https://api.x.ai/v1",
    models: [
      { id: "grok-3", label: "grok-3" },
      { id: "grok-3-mini", label: "grok-3-mini" },
    ],
  },
  {
    id: "groq",
    label: "Groq",
    hint: "llama-3.3-70b-versatile",
    transport: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    models: [
      { id: "llama-3.3-70b-versatile", label: "llama-3.3-70b-versatile" },
      { id: "llama-3.1-8b-instant", label: "llama-3.1-8b-instant" },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    hint: "openai/gpt-4.1, anthropic/claude-sonnet-4, qwen/qwen3-235b-a22b",
    transport: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    models: [
      { id: "openai/gpt-4.1", label: "openai/gpt-4.1" },
      { id: "anthropic/claude-sonnet-4", label: "anthropic/claude-sonnet-4" },
      { id: "qwen/qwen3-235b-a22b", label: "qwen/qwen3-235b-a22b" },
    ],
  },
];

const BY_ID = new Map(CATALOG.map((entry) => [entry.id, entry]));

/**
 * Retired ids still stored on old projects. The call uses the current model;
 * the saved id itself is left alone.
 */
const LEGACY_MODEL_IDS: Record<string, string> = {
  "claude-3-5-haiku-latest": "claude-haiku-4-5",
  "claude-3-5-haiku-20241022": "claude-haiku-4-5",
};

export function canonicalModelId(model: string): string {
  const trimmed = model.trim();
  return LEGACY_MODEL_IDS[trimmed] ?? trimmed;
}

export type ManagedModelChoice = {
  provider: CatalogProviderId;
  model: string;
  label: string;
};

/** Models the person can pick in credits mode: configured provider and a real price. */
export function managedCatalogModels(available: readonly string[]): ManagedModelChoice[] {
  const ready = new Set(available.filter((id): id is CatalogProviderId => isCatalogProvider(id)));
  const choices: ManagedModelChoice[] = [];
  for (const entry of CATALOG) {
    if (!ready.has(entry.id)) continue;
    for (const model of entry.models) {
      if (!hasBillablePrice(entry.id, model.id)) continue;
      choices.push({
        provider: entry.id,
        model: model.id,
        label: `${entry.label} · ${model.label}`,
      });
    }
  }
  return choices;
}

export function catalogEntry(id: string): CatalogEntry | undefined {
  return isCatalogProvider(id) ? BY_ID.get(id) : undefined;
}

export function catalogLabel(id: string): string {
  return catalogEntry(id)?.label ?? id;
}

export const MODEL_OPTIONS: Record<CatalogProviderId, CatalogModel[]> = CATALOG_IDS.reduce(
  (acc, id) => {
    acc[id] = BY_ID.get(id)?.models ?? [];
    return acc;
  },
  {} as Record<CatalogProviderId, CatalogModel[]>,
);

export function openAICompatibleEndpoint(id: CatalogProviderId): { url: string; headers: Record<string, string> } | null {
  const entry = BY_ID.get(id);
  if (!entry?.baseUrl || entry.transport !== "openai") return null;
  const headers: Record<string, string> = {};
  if (id === "openrouter") {
    headers["http-referer"] = "https://batuta.app";
    headers["x-title"] = "Batuta";
  }
  return { url: `${entry.baseUrl}/chat/completions`, headers };
}

export function accountTitle(account: ProviderAccount, customFallback = "Custom"): string {
  if (account.provider === "custom") return account.label?.trim() || customFallback;
  return catalogLabel(account.provider);
}

export function providerTitle(ref: string, accounts: ProviderAccount[], customFallback = "Custom"): string {
  const account = accounts.find((item) => item.id === ref);
  if (account) return accountTitle(account, customFallback);
  if (isCatalogProvider(ref)) return catalogLabel(ref);
  return customFallback;
}

export function modelChoices(ref: string, accounts: ProviderAccount[]): CatalogModel[] {
  const account = accounts.find((item) => item.id === ref);
  const provider = account?.provider ?? (isCatalogProvider(ref) ? ref : null);
  if (provider && isCatalogProvider(provider)) return MODEL_OPTIONS[provider];
  const model = account?.model?.trim();
  return model ? [{ id: model, label: model }] : [];
}

export function defaultModelFor(ref: string, accounts: ProviderAccount[]): string {
  const account = accounts.find((item) => item.id === ref);
  if (account?.model?.trim()) return account.model.trim();
  return modelChoices(ref, accounts)[0]?.id ?? "";
}

/** In cloud mode a deployment env key is not the user's key, so it cannot make BYOK ready. */
function serverKeysForByok(serverKeys: ServerKeyFlags, cloudMode: boolean): ServerKeyFlags {
  if (!cloudMode) return serverKeys;
  const ignored = {} as ServerKeyFlags;
  for (const id of CATALOG_IDS) ignored[id] = false;
  return ignored;
}

export function visibleAccounts(
  accounts: ProviderAccount[],
  secrets: SecretMap,
  serverKeys: ServerKeyFlags,
  options?: { cloudMode?: boolean },
): ProviderAccount[] {
  const flags = serverKeysForByok(serverKeys, options?.cloudMode === true);
  const saved = new Map(accounts.map((account) => [account.id, account]));
  const ordered: ProviderAccount[] = [];
  for (const id of CATALOG_IDS) {
    const account = saved.get(id);
    const hasSecret = Boolean(secrets[id]?.trim());
    if (flags[id] || hasSecret || account) {
      ordered.push(account ?? { id, provider: id });
    }
  }
  for (const account of accounts) {
    if (account.provider === "custom" && !ordered.some((item) => item.id === account.id)) ordered.push(account);
  }
  return ordered;
}

export function readyAccounts(
  accounts: ProviderAccount[],
  secrets: SecretMap,
  serverKeys: ServerKeyFlags,
  options?: { cloudMode?: boolean },
): ProviderAccount[] {
  const cloudMode = options?.cloudMode === true;
  const flags = serverKeysForByok(serverKeys, cloudMode);
  return visibleAccounts(accounts, secrets, serverKeys, options).filter(
    (account) => (!cloudMode && serverHasKey(flags, account.id)) || Boolean(secrets[account.id]?.trim()),
  );
}

export function pickerAccounts(_current: string, visible: ProviderAccount[]): ProviderAccount[] {
  return visible;
}

export function endpointFor(
  ref: string,
  accounts: ProviderAccount[],
): { provider: ProviderId; baseUrl?: string } | null {
  // «IA gratis en tu ordenador»: Ollama needs no account and no key. The server only allows it in local mode.
  if (ref === "ollama") return { provider: "ollama" };
  const account = accounts.find((item) => item.id === ref);
  if (account?.provider === "custom") {
    if (!account.baseUrl?.trim()) return null;
    return { provider: "custom", baseUrl: account.baseUrl.trim() };
  }
  if (account && isCatalogProvider(account.provider)) return { provider: account.provider };
  if (isCatalogProvider(ref)) return { provider: ref };
  return null;
}

export function serverHasKey(flags: ServerKeyFlags, ref: string): boolean {
  return Boolean((flags as Record<string, boolean | undefined>)[ref]);
}

const OUTPUT_TOKEN_CEILING: Record<CatalogProviderId, number> = {
  openai: 16384,
  anthropic: 8192,
  gemini: 16384,
  qwen: 8192,
  deepseek: 8192,
  mistral: 8192,
  xai: 16384,
  groq: 8192,
  openrouter: 8192,
};

/** Output-token ceiling for a provider/model. Stays inside each API's real maximum. */
export function outputTokenLimit(provider: string, model: string): number {
  const name = model.trim().toLowerCase();
  if (provider === "openai") {
    if (name.startsWith("gpt-3.5") || name === "gpt-4" || name.startsWith("gpt-4-")) return 4096;
    return 16384;
  }
  if (provider === "anthropic") {
    if (name.includes("sonnet") || name.includes("opus")) return 16384;
    return 8192;
  }
  if (provider === "gemini") return 16384;
  if (provider === "xai") return 16384;
  if (provider === "deepseek") return 8192;
  if (provider === "custom") return 8192;
  if (isCatalogProvider(provider)) return OUTPUT_TOKEN_CEILING[provider];
  return 8192;
}

export function resolveMaxTokens(provider: string, model: string, requested?: number): number {
  const ceiling = outputTokenLimit(provider, model);
  if (typeof requested !== "number" || !Number.isFinite(requested) || requested <= 0) return ceiling;
  return Math.min(Math.floor(requested), ceiling);
}
