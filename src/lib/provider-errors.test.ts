import { describe, expect, it } from "vitest";
import { friendlyProviderError } from "@/lib/provider-errors";

describe("friendlyProviderError", () => {
  it("explains a wrong key in plain Spanish with a next step", () => {
    const text = friendlyProviderError("Incorrect API key provided: sk-test-************cdef. You can find your API key at https://platform.openai.com/account/api-keys.", "es", "OpenAI");
    expect(text).toContain("La clave de OpenAI no funciona");
    expect(text).toContain("Ajustes");
    expect(text).not.toContain("platform.openai.com");
  });

  it("covers the usual provider failures in both languages", () => {
    const cases: Array<[string, string, string]> = [
      ["x-api-key header is invalid", "key doesn't work", "La clave de"],
      ["You exceeded your current quota, please check your plan and billing details.", "no balance", "no tienes saldo"],
      ["Your credit balance is too low to access the Anthropic API", "no balance", "no tienes saldo"],
      ["Rate limit reached for gpt-4.1", "too many requests", "demasiadas peticiones"],
      ["The model gpt-9 does not exist or you do not have access to it", "can't find the chosen model", "no encuentra el modelo"],
      ["Overloaded", "overloaded", "saturada"],
    ];
    for (const [raw, en, es] of cases) {
      expect(friendlyProviderError(raw, "en", "Claude")).toContain(en);
      expect(friendlyProviderError(raw, "es", "Claude")).toContain(es);
    }
  });

  it("leaves unknown messages and empty ones as they are", () => {
    expect(friendlyProviderError("Algo raro pasó en el servidor", "es", "Gemini")).toBe("Algo raro pasó en el servidor");
    expect(friendlyProviderError(undefined, "es", "Gemini")).toBe("");
  });
});
