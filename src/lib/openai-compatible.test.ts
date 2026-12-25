import { describe, expect, it, vi } from "vitest";
import {
  compatHeaders,
  discoverOpenAIModels,
  normalizeOpenAIBaseUrl,
  OPENAI_COMPAT_PRESETS,
  parseModelList,
  presetForBaseUrl,
} from "@/lib/openai-compatible";
import { complete } from "@/lib/providers";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("OpenAI-compatible base URL", () => {
  it("normalizes LM Studio, vLLM and full endpoint URLs without doubling /v1", () => {
    expect(normalizeOpenAIBaseUrl("http://localhost:1234")).toBe("http://localhost:1234/v1");
    expect(normalizeOpenAIBaseUrl("http://localhost:1234/")).toBe("http://localhost:1234/v1");
    expect(normalizeOpenAIBaseUrl("http://localhost:1234/v1")).toBe("http://localhost:1234/v1");
    expect(normalizeOpenAIBaseUrl("http://localhost:1234/v1/")).toBe("http://localhost:1234/v1");
    expect(normalizeOpenAIBaseUrl("http://localhost:1234/v1/chat/completions")).toBe("http://localhost:1234/v1");
    expect(normalizeOpenAIBaseUrl("https://gpu.lab.edu/v1")).toBe("https://gpu.lab.edu/v1");
    expect(normalizeOpenAIBaseUrl("http://192.168.1.20:8000/v1/models")).toBe("http://192.168.1.20:8000/v1");
    expect(normalizeOpenAIBaseUrl("localhost:8080")).toBe("http://localhost:8080/v1");
    expect(normalizeOpenAIBaseUrl("https://tgi.example.org/openai")).toBe("https://tgi.example.org/openai/v1");
  });

  it("rejects empty, non-http and metadata addresses", () => {
    expect(() => normalizeOpenAIBaseUrl("")).toThrow();
    expect(() => normalizeOpenAIBaseUrl("file:///etc/passwd")).toThrow();
    expect(() => normalizeOpenAIBaseUrl("http://169.254.169.254/v1")).toThrow();
    expect(() => normalizeOpenAIBaseUrl("http://user:pass@localhost:1234/v1")).toThrow();
  });

  it("offers one-click presets", () => {
    expect(OPENAI_COMPAT_PRESETS.map((p) => p.baseUrl)).toEqual([
      "http://localhost:1234/v1",
      "http://localhost:8000/v1",
      "http://localhost:8080/v1",
      "",
    ]);
    expect(presetForBaseUrl("http://localhost:8000")).toBe("vllm");
    expect(presetForBaseUrl("https://gpu.lab.edu/v1")).toBe("other");
  });
});

describe("model discovery", () => {
  it("lists model ids and sends the optional bearer key", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ id: "qwen2.5-7b-instruct" }, { id: "gemma-3-4b" }, { id: "text-embedding-nomic" }] }));
    const result = await discoverOpenAIModels("http://localhost:1234", "secret-key", "es", fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, baseUrl: "http://localhost:1234/v1", models: ["qwen2.5-7b-instruct", "gemma-3-4b"] });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:1234/v1/models");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secret-key");
  });

  it("omits authorization when there is no key", () => {
    expect(compatHeaders("").authorization).toBeUndefined();
    expect(compatHeaders(undefined).authorization).toBeUndefined();
  });

  it("reads plain arrays too", () => {
    expect(parseModelList(["a", { name: "b" }])).toEqual(["a", "b"]);
  });

  it("explains an unreachable server and offers manual model entry", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await discoverOpenAIModels("http://localhost:1234/v1", "", "en", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.manual).toBe(true);
      expect(result.error).toMatch(/Could not connect/);
    }
  });

  it("reports a rejected key", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "bad key" }, 401));
    const result = await discoverOpenAIModels("https://gpu.lab.edu/v1", "wrong", "es", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/clave/);
  });
});

describe("chat completion through an OpenAI-compatible server", () => {
  it("posts to <base>/chat/completions without a key and parses the answer", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ choices: [{ finish_reason: "stop", message: { content: "Hola desde LM Studio" } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }),
    );
    const result = await complete(
      { provider: "openai-compatible", model: "qwen2.5-7b-instruct", apiKey: "", baseUrl: "http://localhost:1234", messages: [{ role: "user", content: "hola" }] },
      fetchImpl as unknown as typeof fetch,
      "es",
    );
    expect(result.text).toBe("Hola desde LM Studio");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:1234/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
    expect(JSON.parse(String(init.body)).model).toBe("qwen2.5-7b-instruct");
  });

  it("sends the bearer key when one is set", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "ok" } }] }));
    await complete(
      { provider: "openai-compatible", model: "lab-model", apiKey: "lab-token", baseUrl: "https://gpu.lab.edu/v1", messages: [{ role: "user", content: "hola" }] },
      fetchImpl as unknown as typeof fetch,
      "en",
    );
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer lab-token");
  });

  it("explains a missing model", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: "The model 'x' does not exist" } }, 404));
    await expect(
      complete(
        { provider: "openai-compatible", model: "x", apiKey: "", baseUrl: "http://localhost:8000/v1", messages: [{ role: "user", content: "hola" }] },
        fetchImpl as unknown as typeof fetch,
        "es",
        { sleep: async () => {} },
      ),
    ).rejects.toThrow(/no tiene cargado el modelo/);
  });

  it("explains an unreachable server", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(
      complete(
        { provider: "openai-compatible", model: "x", apiKey: "", baseUrl: "http://localhost:8000/v1", messages: [{ role: "user", content: "hola" }] },
        fetchImpl as unknown as typeof fetch,
        "en",
        { sleep: async () => {} },
      ),
    ).rejects.toThrow(/Could not connect to the server/);
  });

  it("rejects an unsafe address before calling the network", async () => {
    const fetchImpl = vi.fn();
    await expect(
      complete(
        { provider: "openai-compatible", model: "x", apiKey: "", baseUrl: "http://169.254.169.254/v1", messages: [{ role: "user", content: "hola" }] },
        fetchImpl as unknown as typeof fetch,
        "es",
      ),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
