import { describe, expect, it, vi } from "vitest";
import {
  handleOllamaPullRequest,
  isModelInstalled,
  normalizeOllamaModelName,
  parsePullProgressLine,
} from "@/lib/ollama-pull";

describe("normalizeOllamaModelName", () => {
  it("accepts standard Ollama model names and normalizes case/whitespace", () => {
    expect(normalizeOllamaModelName("qwen3.5:9b")).toBe("qwen3.5:9b");
    expect(normalizeOllamaModelName("  Gemma4:E4B  ")).toBe("gemma4:e4b");
    expect(normalizeOllamaModelName("library/llama3.2:3b")).toBe("library/llama3.2:3b");
    expect(normalizeOllamaModelName("mistral")).toBe("mistral");
  });

  it("rejects empty values, path traversal, arbitrary URLs, and shell metacharacters", () => {
    expect(normalizeOllamaModelName("")).toBeNull();
    expect(normalizeOllamaModelName("   ")).toBeNull();
    expect(normalizeOllamaModelName(null)).toBeNull();
    expect(normalizeOllamaModelName(123)).toBeNull();
    expect(normalizeOllamaModelName("../etc/passwd")).toBeNull();
    expect(normalizeOllamaModelName("foo/../bar")).toBeNull();
    expect(normalizeOllamaModelName("http://evil.com/model")).toBeNull();
    expect(normalizeOllamaModelName("https://evil.com/model")).toBeNull();
    expect(normalizeOllamaModelName("qwen3.5:9b; rm -rf /")).toBeNull();
    expect(normalizeOllamaModelName("qwen3.5:9b && echo hi")).toBeNull();
    expect(normalizeOllamaModelName("/leading-slash")).toBeNull();
    expect(normalizeOllamaModelName("trailing-colon:")).toBeNull();
    expect(normalizeOllamaModelName("a".repeat(90))).toBeNull();
  });
});

describe("isModelInstalled", () => {
  it("matches exact model tags and :latest default", () => {
    expect(isModelInstalled(["qwen3.5:9b", "gemma4:e4b"], "qwen3.5:9b")).toBe(true);
    expect(isModelInstalled(["llama3.2:latest"], "llama3.2")).toBe(true);
    expect(isModelInstalled(["qwen3.5:4b"], "qwen3.5:9b")).toBe(false);
  });
});

describe("parsePullProgressLine", () => {
  it("computes progress percentage and detects completion or errors", () => {
    expect(parsePullProgressLine('{"status":"downloading","completed":50,"total":200}')).toEqual({
      status: "downloading",
      completed: 50,
      total: 200,
      percent: 25,
      done: false,
    });
    expect(parsePullProgressLine('{"status":"success"}')).toEqual({
      status: "success",
      percent: 100,
      done: true,
    });
    expect(parsePullProgressLine('{"error":"pull model manifest: file does not exist"}')).toEqual({
      status: "error",
      error: "pull model manifest: file does not exist",
      done: true,
    });
    expect(parsePullProgressLine("not json")).toBeNull();
  });
});

describe("handleOllamaPullRequest", () => {
  it("returns 403 when local providers are disabled", async () => {
    const req = new Request("http://localhost:3000/api/local-models/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "qwen3.5:9b" }),
    });
    const res = await handleOllamaPullRequest(req, { env: { BATUTA_DISABLE_LOCAL: "1" } });
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid model names and never calls fetch", async () => {
    const fetchMock = vi.fn();
    const req = new Request("http://localhost:3000/api/local-models/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "http://example.com/evil" }),
    });
    const res = await handleOllamaPullRequest(req, { env: {}, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects non-loopback OLLAMA_BASE_URL", async () => {
    const fetchMock = vi.fn();
    const req = new Request("http://localhost:3000/api/local-models/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "qwen3.5:9b" }),
    });
    const res = await handleOllamaPullRequest(req, {
      env: { OLLAMA_BASE_URL: "http://192.168.1.50:11434/v1" },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("streams NDJSON progress from loopback Ollama /api/pull", async () => {
    const ndjson = '{"status":"pulling manifest"}\n{"status":"downloading","completed":50,"total":100}\n{"status":"success"}\n';
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("http://127.0.0.1:11434/api/pull");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({ name: "qwen3.5:9b", stream: true });
      return new Response(ndjson, { status: 200, headers: { "content-type": "application/x-ndjson" } });
    });

    const req = new Request("http://localhost:3000/api/local-models/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "qwen3.5:9b" }),
    });
    const res = await handleOllamaPullRequest(req, {
      env: { OLLAMA_BASE_URL: "http://127.0.0.1:11434/v1" },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    expect(await res.text()).toBe(ndjson);
  });

  it("returns 502 when Ollama is unreachable", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const req = new Request("http://localhost:3000/api/local-models/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "gemma4:e4b" }),
    });
    const res = await handleOllamaPullRequest(req, { env: {}, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(res.status).toBe(502);
  });
});
