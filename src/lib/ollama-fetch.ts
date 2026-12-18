import { request } from "node:http";

/** Local models on a CPU can take many minutes for one answer. */
export const OLLAMA_TIMEOUT_MS = 15 * 60_000;

/**
 * fetch for the local Ollama server only. Node's built-in fetch gives up after 5 minutes without response headers,
 * which a slow local model can hit, so this uses node:http with a longer timeout. Loopback only: callers pass ollamaBaseUrl().
 */
export function localFetch(timeoutMs = OLLAMA_TIMEOUT_MS): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const body = typeof init?.body === "string" ? init.body : "";
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    if (body) headers["content-length"] = String(Buffer.byteLength(body));
    return new Promise<Response>((resolve, reject) => {
      const req = request(
        { hostname: url.hostname, port: url.port || 80, path: url.pathname + url.search, method: init?.method ?? "GET", headers, timeout: timeoutMs },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 502, headers: { "content-type": String(res.headers["content-type"] ?? "application/json") } })));
          res.on("error", reject);
        },
      );
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", reject);
      const signal = init?.signal;
      if (signal) {
        if (signal.aborted) {
          req.destroy();
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        signal.addEventListener("abort", () => {
          req.destroy();
          reject(new DOMException("Aborted", "AbortError"));
        });
      }
      if (body) req.write(body);
      req.end();
    });
  }) as typeof fetch;
}
