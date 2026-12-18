import { describe, expect, it } from "vitest";
import { addUsage, cheapestRow, costUsd, priceFor, pricesByProvider, PRICE_TABLE } from "@/lib/pricing";
import { CATALOG_IDS } from "@/lib/types";

describe("model prices", () => {
  it("covers every supported provider with approximate per-million rates", () => {
    const providers = new Set(PRICE_TABLE.map((row) => row.provider));
    expect([...providers].sort()).toEqual([...CATALOG_IDS].sort());
    for (const row of PRICE_TABLE) {
      expect(row.inputPerMillion).toBeGreaterThan(0);
      expect(row.outputPerMillion).toBeGreaterThan(0);
    }
    expect(priceFor("openai", "gpt-4.1")).toMatchObject({ inputPerMillion: 2, outputPerMillion: 8 });
    expect(priceFor("openai", "unknown")).toBeNull();
  });

  it("prices a million tokens and marks the lowest combined rate", () => {
    const row = priceFor("openai", "gpt-4o-mini");
    expect(row && costUsd(row, 1_000_000, 0)).toBeCloseTo(0.15);
    expect(row && costUsd(row, 0, 2_000_000)).toBeCloseTo(1.2);
    const lowest = cheapestRow();
    expect(lowest.provider).toBe("groq");
    expect(lowest.model).toBe("llama-3.1-8b-instant");
  });

  it("accumulates spend per model and keeps estimated tokens separate", () => {
    const costs = addUsage([], [
      { provider: "openai", model: "gpt-4.1", inputTokens: 1_000_000, outputTokens: 0, estimated: false },
      { provider: "openai", model: "gpt-4.1", inputTokens: 4, outputTokens: 4, estimated: true },
    ]);
    expect(costs).toHaveLength(1);
    expect(costs[0]?.inputTokens).toBe(1_000_004);
    expect(costs[0]?.estimatedInput).toBe(4);
    expect(costs[0]?.usd).toBeCloseTo(2.00004);
    expect(costs[0]?.calls).toBe(2);
  });

  it("can limit the comparison to the providers that are configured", () => {
    expect(pricesByProvider().map((group) => group.provider)).toHaveLength(9);
    expect(pricesByProvider(["openai"]).map((group) => group.provider)).toEqual(["openai"]);
    expect(pricesByProvider([]).flatMap((group) => group.rows)).toEqual([]);
  });
});
