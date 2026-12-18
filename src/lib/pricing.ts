import type { CatalogProviderId, CostBucket } from "@/lib/types";
import type { UsageLine } from "@/lib/usage";

export type PriceRow = {
  provider: CatalogProviderId;
  model: string;
  label: string;
  inputPerMillion: number;
  outputPerMillion: number;
};

/**
 * Approximate public list prices in USD per 1M tokens.
 * OpenRouter rows follow the upstream model; the router may add a small fee.
 * DeepSeek figures are cache-miss rates.
 */
export const PRICE_TABLE: PriceRow[] = [
  { provider: "openai", model: "gpt-4.1", label: "GPT-4.1", inputPerMillion: 2, outputPerMillion: 8 },
  { provider: "openai", model: "gpt-4.1-mini", label: "GPT-4.1 mini", inputPerMillion: 0.4, outputPerMillion: 1.6 },
  { provider: "openai", model: "gpt-4o", label: "GPT-4o", inputPerMillion: 2.5, outputPerMillion: 10 },
  { provider: "openai", model: "gpt-4o-mini", label: "GPT-4o mini", inputPerMillion: 0.15, outputPerMillion: 0.6 },
  { provider: "anthropic", model: "claude-opus-4-20250514", label: "Claude Opus 4", inputPerMillion: 15, outputPerMillion: 75 },
  { provider: "anthropic", model: "claude-sonnet-4-20250514", label: "Claude Sonnet 4", inputPerMillion: 3, outputPerMillion: 15 },
  { provider: "anthropic", model: "claude-haiku-4-5", label: "Claude Haiku 4.5", inputPerMillion: 1, outputPerMillion: 5 },
  { provider: "anthropic", model: "claude-3-5-haiku-latest", label: "Claude Haiku 3.5", inputPerMillion: 0.8, outputPerMillion: 4 },
  { provider: "gemini", model: "gemini-2.5-pro", label: "Gemini 2.5 Pro", inputPerMillion: 1.25, outputPerMillion: 10 },
  { provider: "gemini", model: "gemini-2.5-flash", label: "Gemini 2.5 Flash", inputPerMillion: 0.3, outputPerMillion: 2.5 },
  { provider: "qwen", model: "qwen-max", label: "Qwen Max", inputPerMillion: 1.6, outputPerMillion: 6.4 },
  { provider: "qwen", model: "qwen-plus", label: "Qwen Plus", inputPerMillion: 0.4, outputPerMillion: 1.2 },
  { provider: "qwen", model: "qwen-turbo", label: "Qwen Turbo", inputPerMillion: 0.05, outputPerMillion: 0.2 },
  { provider: "deepseek", model: "deepseek-chat", label: "DeepSeek V3", inputPerMillion: 0.27, outputPerMillion: 1.1 },
  { provider: "deepseek", model: "deepseek-reasoner", label: "DeepSeek R1", inputPerMillion: 0.55, outputPerMillion: 2.19 },
  { provider: "mistral", model: "mistral-large-latest", label: "Mistral Large", inputPerMillion: 2, outputPerMillion: 6 },
  { provider: "mistral", model: "mistral-small-latest", label: "Mistral Small", inputPerMillion: 0.1, outputPerMillion: 0.3 },
  { provider: "xai", model: "grok-3", label: "Grok 3", inputPerMillion: 3, outputPerMillion: 15 },
  { provider: "xai", model: "grok-3-mini", label: "Grok 3 mini", inputPerMillion: 0.3, outputPerMillion: 0.5 },
  { provider: "groq", model: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", inputPerMillion: 0.59, outputPerMillion: 0.79 },
  { provider: "groq", model: "llama-3.1-8b-instant", label: "Llama 3.1 8B", inputPerMillion: 0.05, outputPerMillion: 0.08 },
  { provider: "openrouter", model: "openai/gpt-4.1", label: "GPT-4.1", inputPerMillion: 2, outputPerMillion: 8 },
  { provider: "openrouter", model: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4", inputPerMillion: 3, outputPerMillion: 15 },
  { provider: "openrouter", model: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro", inputPerMillion: 1.25, outputPerMillion: 10 },
  { provider: "openrouter", model: "deepseek/deepseek-chat", label: "DeepSeek V3", inputPerMillion: 0.27, outputPerMillion: 1.1 },
];

export function priceFor(provider: string, model: string): PriceRow | null {
  return PRICE_TABLE.find((row) => row.provider === provider && row.model === model) ?? null;
}

/** A credit call needs a real positive list price. A missing row is not free. */
export function hasBillablePrice(provider: string, model: string): boolean {
  const row = priceFor(provider, model);
  if (!row) return false;
  return row.inputPerMillion > 0 && row.outputPerMillion > 0 && Number.isFinite(row.inputPerMillion) && Number.isFinite(row.outputPerMillion);
}

export function combinedRate(row: PriceRow): number {
  return row.inputPerMillion + row.outputPerMillion;
}

export function cheapestRow(): PriceRow {
  return PRICE_TABLE.reduce((best, row) => (combinedRate(row) < combinedRate(best) ? row : best));
}

export function costUsd(row: PriceRow, inputTokens: number, outputTokens: number): number {
  return (inputTokens * row.inputPerMillion + outputTokens * row.outputPerMillion) / 1_000_000;
}

export function formatRate(value: number): string {
  return `$${value.toFixed(2)}`;
}

export function formatSpend(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0.00";
  if (value < 0.0001) return "< $0.0001";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function addUsage(costs: CostBucket[], lines: UsageLine[]): CostBucket[] {
  const next = costs.map((bucket) => ({ ...bucket }));
  for (const line of lines) {
    const row = priceFor(line.provider, line.model);
    const usd = row ? costUsd(row, line.inputTokens, line.outputTokens) : 0;
    const existing = next.find((bucket) => bucket.provider === line.provider && bucket.model === line.model);
    if (!existing) {
      next.push({
        provider: line.provider,
        model: line.model,
        inputTokens: line.inputTokens,
        outputTokens: line.outputTokens,
        estimatedInput: line.estimated ? line.inputTokens : 0,
        estimatedOutput: line.estimated ? line.outputTokens : 0,
        usd,
        calls: 1,
      });
      continue;
    }
    existing.inputTokens += line.inputTokens;
    existing.outputTokens += line.outputTokens;
    if (line.estimated) {
      existing.estimatedInput += line.inputTokens;
      existing.estimatedOutput += line.outputTokens;
    }
    existing.usd += usd;
    existing.calls += 1;
  }
  return next;
}

export function pricesByProvider(only?: readonly string[]): { provider: CatalogProviderId; rows: PriceRow[] }[] {
  const groups: { provider: CatalogProviderId; rows: PriceRow[] }[] = [];
  for (const row of PRICE_TABLE) {
    if (only && !only.includes(row.provider)) continue;
    const group = groups.find((item) => item.provider === row.provider);
    if (group) group.rows.push(row);
    else groups.push({ provider: row.provider, rows: [row] });
  }
  return groups;
}
