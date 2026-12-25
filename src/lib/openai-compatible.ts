/**
 * Any open-source model server that speaks the OpenAI API: LM Studio, vLLM, llama.cpp, Hugging Face TGI,
 * or a lab's own GPU server. Batuta Core runs on the person's own machine, so its server may reach
 * loopback and LAN addresses (unlike the hosted web app). Cloud metadata addresses are always refused.
 */

export const OPENAI_COMPATIBLE_PROVIDER = "openai-compatible";

export type OpenAICompatPresetId = "lmstudio" | "vllm" | "llamacpp" | "other";

export const OPENAI_COMPAT_PRESETS: ReadonlyArray<{ id: OpenAICompatPresetId; label: string; baseUrl: string }> = [
  { id: "lmstudio", label: "LM Studio", baseUrl: "http://localhost:1234/v1" },
  { id: "vllm", label: "vLLM", baseUrl: "http://localhost:8000/v1" },
  { id: "llamacpp", label: "llama.cpp", baseUrl: "http://localhost:8080/v1" },
  { id: "other", label: "Otra URL", baseUrl: "" },
];

export type CompatUrlProblem = "empty" | "format" | "scheme" | "metadata";

export class CompatUrlError extends Error {
  readonly problem: CompatUrlProblem;
  constructor(problem: CompatUrlProblem) {
    super(compatUrlMessage(problem, "es"));
    this.name = "CompatUrlError";
    this.problem = problem;
  }
}

export function compatUrlMessage(problem: CompatUrlProblem, locale: "es" | "en"): string {
  const es: Record<CompatUrlProblem, string> = {
    empty: "Escribe la dirección del servidor, por ejemplo http://localhost:1234/v1.",
    format: "Esa dirección no es válida. Ejemplo: http://localhost:1234/v1.",
    scheme: "La dirección debe empezar por http:// o https://.",
    metadata: "Esa dirección no está permitida.",
  };
  const en: Record<CompatUrlProblem, string> = {
    empty: "Enter the server address, for example http://localhost:1234/v1.",
    format: "That address is not valid. Example: http://localhost:1234/v1.",
    scheme: "The address must start with http:// or https://.",
    metadata: "That address is not allowed.",
  };
  return (locale === "en" ? en : es)[problem];
}

const METADATA_HOSTS = new Set(["169.254.169.254", "metadata", "metadata.google.internal", "metadata.google.com", "instance-data", "[fd00:ec2::254]"]);

/**
 * Accepts http://localhost:1234, http://localhost:1234/v1, https://gpu.lab.edu/v1 or a full
 * .../v1/chat/completions URL, and returns the API root ending in /v1 (never /v1/v1).
 */
export function normalizeOpenAIBaseUrl(raw: string): string {
  let value = (raw ?? "").trim();
  if (!value) throw new CompatUrlError("empty");
  if (value.length > 300 || /\s/.test(value)) throw new CompatUrlError("format");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    // Bare "localhost:1234" or "192.168.1.20:8000": assume plain http on the local network.
    if (/^(localhost|127\.0\.0\.1|\[::1\]|\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9-]+(?:\.[a-z0-9-]+)*)(:\d+)?(\/.*)?$/i.test(value)) {
      const host = value.split(/[:/]/)[0]!.toLowerCase();
      const local = host === "localhost" || host === "127.0.0.1" || /^(10|192)\./.test(host) || /^172\./.test(host) || !host.includes(".");
      value = (local ? "http://" : "https://") + value;
    } else {
      throw new CompatUrlError("format");
    }
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CompatUrlError("format");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new CompatUrlError("scheme");
  if (url.username || url.password || url.search || url.hash) throw new CompatUrlError("format");
  const host = url.hostname.toLowerCase();
  if (METADATA_HOSTS.has(host) || host.startsWith("169.254.")) throw new CompatUrlError("metadata");
  let path = url.pathname.replace(/\/+$/, "");
  path = path.replace(/\/(chat\/completions|completions|models)$/i, "");
  if (!/\/v1$/i.test(path)) path = path + "/v1";
  return url.origin + path;
}

export function presetForBaseUrl(baseUrl: string): OpenAICompatPresetId {
  try {
    const normalized = normalizeOpenAIBaseUrl(baseUrl);
    const found = OPENAI_COMPAT_PRESETS.find((preset) => preset.baseUrl && preset.baseUrl === normalized);
    return found ? found.id : "other";
  } catch {
    return "other";
  }
}

export function compatHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const key = apiKey?.trim();
  if (key) headers.authorization = "Bearer " + key;
  return headers;
}

/** Model IDs from an OpenAI-style { data: [{ id }] } list, or a plain array. */
export function parseModelList(json: unknown): string[] {
  const list = Array.isArray(json)
    ? json
    : json && typeof json === "object" && Array.isArray((json as { data?: unknown }).data)
      ? ((json as { data: unknown[] }).data)
      : json && typeof json === "object" && Array.isArray((json as { models?: unknown }).models)
        ? ((json as { models: unknown[] }).models)
        : [];
  const ids: string[] = [];
  for (const item of list) {
    const id =
      typeof item === "string"
        ? item
        : item && typeof item === "object"
          ? String((item as { id?: unknown; name?: unknown; model?: unknown }).id ?? (item as { name?: unknown }).name ?? (item as { model?: unknown }).model ?? "")
          : "";
    const clean = id.trim();
    if (clean && clean.length <= 200 && !ids.includes(clean) && !/embed/i.test(clean)) ids.push(clean);
  }
  return ids.slice(0, 100);
}

export type DiscoverResult = { ok: true; baseUrl: string; models: string[] } | { ok: false; baseUrl?: string; error: string; manual: boolean };

function unreachable(baseUrl: string, locale: "es" | "en"): string {
  return locale === "en"
    ? "Could not connect to " + baseUrl + ". Make sure the server is running (in LM Studio, start the local server)."
    : "No puedo conectar con " + baseUrl + ". Comprueba que el servidor está arrancado (en LM Studio, inicia el servidor local).";
}

/** GET <base>/models. Never throws. When the server has no model list, manual=true tells the UI to offer a manual model name. */
export async function discoverOpenAIModels(
  rawBaseUrl: string,
  apiKey: string | undefined,
  locale: "es" | "en" = "es",
  fetchImpl: typeof fetch = fetch,
): Promise<DiscoverResult> {
  let baseUrl: string;
  try {
    baseUrl = normalizeOpenAIBaseUrl(rawBaseUrl);
  } catch (error) {
    const problem = error instanceof CompatUrlError ? error.problem : "format";
    return { ok: false, error: compatUrlMessage(problem, locale), manual: false };
  }
  let response: Response;
  try {
    response = await fetchImpl(baseUrl + "/models", {
      method: "GET",
      headers: compatHeaders(apiKey),
      signal: AbortSignal.timeout(8_000),
      redirect: "error",
    });
  } catch {
    return { ok: false, baseUrl, error: unreachable(baseUrl, locale), manual: true };
  }
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      baseUrl,
      manual: false,
      error: locale === "en" ? "The server rejected the API key. Check it and try again." : "El servidor rechazó la clave de API. Revísala e inténtalo de nuevo.",
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      baseUrl,
      manual: true,
      error:
        locale === "en"
          ? "The server answered, but it does not list its models (HTTP " + response.status + "). Type the model name by hand."
          : "El servidor responde, pero no muestra su lista de modelos (HTTP " + response.status + "). Escribe el nombre del modelo a mano.",
    };
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  const models = parseModelList(json);
  if (models.length === 0) {
    return {
      ok: false,
      baseUrl,
      manual: true,
      error:
        locale === "en"
          ? "Connected, but the server returned no models. Load a model in the server, or type its name by hand."
          : "Conectado, pero el servidor no devolvió modelos. Carga un modelo en el servidor o escribe su nombre a mano.",
    };
  }
  return { ok: true, baseUrl, models };
}

export function compatServerError(status: number, detail: string, model: string, locale: "es" | "en"): string {
  if (status === 404 || /model.*(not found|does not exist)|not found.*model/i.test(detail)) {
    return locale === "en"
      ? "The server does not have the model «" + model + "» loaded. Load it or pick another detected model."
      : "El servidor no tiene cargado el modelo «" + model + "». Cárgalo o elige otro modelo detectado.";
  }
  if (status === 401 || status === 403) {
    return locale === "en" ? "The server rejected the API key." : "El servidor rechazó la clave de API.";
  }
  return detail || (locale === "en" ? "The server responded with status " + status + "." : "El servidor respondió con error " + status + ".");
}
