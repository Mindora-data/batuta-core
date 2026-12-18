import type { Locale } from "@/lib/i18n";
import type { CompletionResult, JsonObject, ModelMessage, ToolCall, ToolDef } from "@/lib/types";
import { cleanQuery, mergeMatches, readLineWindow, searchLoadedFiles, searchRemotePaths, suggestPaths, type SearchRepo } from "@/lib/repo-tools";
import { untrustedInstruction, wrapUntrusted } from "@/lib/untrusted";

/**
 * One repo, one question, a fresh short context. In a project with several repos the Director
 * sends one of these per repo instead of reading everything itself, which is what lets a small
 * local model answer questions that span the server and the app.
 * The investigator only reads: it never writes files.
 */

export const INVESTIGATE_MAX_STEPS = 6;
const READ_LINES = 150;
const READ_CHARS = 12_000;

export type InvestigateInput = {
  alias: string;
  repoLabel: string;
  primary: boolean;
  /** Every repo short name of the project, so prefixed paths of other repos are ignored. */
  aliases: string[];
  question: string;
  locale: Locale;
  /** Every project file. Only this repo's are used. */
  files: { name: string; content: string; encoding?: string }[];
  /** Paths still on GitHub, as stored (extra repos with their prefix). */
  remotePaths: string[];
  /** Routed search: accepts "alias:" prefixes. */
  search?: SearchRepo;
  /** Routed read: accepts stored names. */
  read?: (path: string) => Promise<{ content: string } | { error: string }>;
  call: (messages: ModelMessage[], tools: ToolDef[]) => Promise<CompletionResult>;
  maxSteps?: number;
  signal?: AbortSignal;
  onStep?: (kind: "search" | "read", detail: string) => void;
};

export type InvestigateOutput = { findings: string; steps: number; read: string[]; partial: boolean };

/** Stored name for a path inside this repo. The model never types the prefix. */
export function scopedName(alias: string, primary: boolean, path: string): string {
  const bare = path.trim().replace(/^\.?\/+/, "");
  const own = alias + ":";
  const inside = bare.toLowerCase().startsWith(own) ? bare.slice(own.length) : bare;
  return primary ? inside : own + inside;
}

/** Path inside this repo for a stored name, or null when the file belongs to another repo. */
export function repoPathOf(alias: string, primary: boolean, stored: string, aliases: string[]): string | null {
  const colon = stored.indexOf(":");
  const head = colon > 0 ? stored.slice(0, colon).toLowerCase() : "";
  if (head && aliases.includes(head)) return head === alias ? stored.slice(colon + 1) : null;
  return primary ? stored : null;
}

function tools(locale: Locale): ToolDef[] {
  const en = locale === "en";
  return [
    {
      name: "search_code",
      description: en ? "Search this repository for a word or short phrase. Returns path:line and the line." : "Busca una palabra o frase corta en este repositorio. Devuelve ruta:línea y la línea.",
      parameters: { type: "object", properties: { query: { type: "string" }, path_prefix: { type: "string", description: en ? "Optional folder, like lib/" : "Carpeta opcional, como lib/" } }, required: ["query"] },
    },
    {
      name: "read_file",
      description: en
        ? "Read lines of a file of this repository, " + READ_LINES + " lines at most. Each line starts with its number."
        : "Lee líneas de un archivo de este repositorio, " + READ_LINES + " como mucho. Cada línea empieza por su número.",
      parameters: {
        type: "object",
        properties: { filename: { type: "string" }, start_line: { type: "number" }, line_count: { type: "number" } },
        required: ["filename"],
      },
    },
    {
      name: "report",
      description: en
        ? "Finish with your findings. Each finding cites path:line. Say what you could not confirm."
        : "Termina con tus hallazgos. Cada hallazgo cita ruta:línea. Di lo que no pudiste confirmar.",
      parameters: { type: "object", properties: { findings: { type: "string" } }, required: ["findings"] },
    },
  ];
}

function system(input: InvestigateInput, maxSteps: number): string {
  if (input.locale === "en") {
    return [
      "You investigate ONLY the repository «" + input.alias + "» (" + input.repoLabel + "). Paths are relative to it; do not add any prefix.",
      "You have " + maxSteps + " tool calls. Plan: search_code for the exact name or route, read only the lines around the matches (start_line a few lines before), then report.",
      "Do not read the same lines twice. Do not guess paths: copy them from search results.",
      "report: short findings, each with path:line. Answer the question, nothing else. Never invent code you did not read.",
      untrustedInstruction("en"),
    ].join("\n");
  }
  return [
    "Investigas SOLO el repositorio «" + input.alias + "» (" + input.repoLabel + "). Las rutas son relativas a él; no añadas ningún prefijo.",
    "Tienes " + maxSteps + " llamadas a herramientas. Plan: search_code con el nombre o la ruta exacta, lee solo las líneas alrededor de los resultados (start_line unas líneas antes) y luego report.",
    "No leas las mismas líneas dos veces. No adivines rutas: cópialas de los resultados de búsqueda.",
    "report: hallazgos breves, cada uno con ruta:línea. Responde a la pregunta y nada más. No inventes código que no leíste.",
    untrustedInstruction("es"),
  ].join("\n");
}

function argText(args: JsonObject, ...keys: string[]): string {
  for (const key of keys) if (typeof args[key] === "string") return (args[key] as string).trim();
  return "";
}

export async function investigateRepo(input: InvestigateInput): Promise<InvestigateOutput> {
  const maxSteps = Math.max(2, Math.min(input.maxSteps ?? INVESTIGATE_MAX_STEPS, 10));
  const aliasList = [input.alias];
  const own = input.files
    .map((file) => ({ ...file, inner: repoPathOf(input.alias, input.primary, file.name, aliasList.concat(otherAliases(input))) }))
    .filter((file): file is typeof file & { inner: string } => file.inner !== null);
  const ownNames = new Set(own.map((file) => file.inner));
  const remote = input.remotePaths
    .map((path) => repoPathOf(input.alias, input.primary, path, aliasList.concat(otherAliases(input))))
    .filter((path): path is string => path !== null && !ownNames.has(path));
  const known = [...ownNames, ...remote];
  const cache = new Map<string, string>();
  const seenReads = new Set<string>();
  const read: string[] = [];
  const messages: ModelMessage[] = [
    { role: "system", content: system(input, maxSteps) },
    { role: "user", content: input.question },
  ];
  const defs = tools(input.locale);
  const en = input.locale === "en";
  let steps = 0;

  const runTool = async (call: ToolCall): Promise<string> => {
    const name = call.name.trim().toLowerCase();
    const args = call.arguments ?? {};
    if (name === "search_code") {
      const query = cleanQuery(args.query ?? args.q);
      if (!query) return JSON.stringify({ ok: false, error: en ? "Say what to search for." : "Di qué buscar." });
      const prefix = argText(args, "path_prefix").replace(/^\.?\/+/, "");
      const local = searchLoadedFiles(own.map((file) => ({ name: file.inner, content: file.content, encoding: file.encoding })), query, prefix ? { pathPrefix: prefix } : {});
      let found: { path: string; line?: number; text: string }[] = [];
      if (input.search) {
        try {
          const result = await input.search(query, { pathPrefix: input.alias + ":" + prefix });
          found = result.matches
            .map((match) => ({ ...match, path: repoPathOf(input.alias, input.primary, match.path, aliasList.concat(otherAliases(input))) ?? "" }))
            .filter((match) => match.path);
        } catch {
          found = [];
        }
      }
      const merged = mergeMatches([local.matches, found, searchRemotePaths(remote.filter((path) => !prefix || path.startsWith(prefix)), query)], 25);
      input.onStep?.("search", query + " · " + merged.matches.length);
      const text = merged.matches.map((match) => match.path + (match.line ? ":" + match.line : "") + "  " + match.text).join("\n");
      return JSON.stringify({ ok: true, count: merged.matches.length, results: wrapUntrusted("repository-file", text || (en ? "(no matches)" : "(sin resultados)"), "search") });
    }
    if (name === "read_file") {
      const path = scopedName(input.alias, true, argText(args, "filename", "file", "path", "name"));
      if (!path) return JSON.stringify({ ok: false, error: en ? "Which file?" : "¿Qué archivo?" });
      let content = cache.get(path) ?? own.find((file) => file.inner === path)?.content;
      if (content === undefined && input.read && known.includes(path)) {
        const fetched = await input.read(scopedName(input.alias, input.primary, path)).catch(() => ({ error: "missing" }));
        if ("content" in fetched) content = fetched.content;
      }
      if (content === undefined) {
        const didYouMean = suggestPaths(path, known);
        return JSON.stringify({ ok: false, error: en ? "That file is not in this repository." : "Ese archivo no está en este repositorio.", ...(didYouMean.length ? { did_you_mean: didYouMean } : {}) });
      }
      cache.set(path, content);
      const start = typeof args.start_line === "number" ? args.start_line : 1;
      const count = typeof args.line_count === "number" ? Math.min(args.line_count, READ_LINES) : READ_LINES;
      const window = readLineWindow(content, start, count, READ_CHARS, true);
      const key = path + "#" + window.from + "-" + window.to;
      if (seenReads.has(key)) {
        return JSON.stringify({ ok: false, error: en ? "You already read these lines. Use them, read other lines, or report." : "Ya leíste estas líneas. Úsalas, lee otras o haz report." });
      }
      seenReads.add(key);
      if (!read.includes(path)) read.push(path);
      input.onStep?.("read", path + ":" + window.from + "-" + window.to);
      return JSON.stringify({
        ok: true,
        filename: path,
        lines: window.from + "-" + window.to,
        totalLines: window.totalLines,
        ...(window.more ? { next_start_line: window.to + 1 } : {}),
        content: wrapUntrusted("repository-file", window.text, path),
      });
    }
    return JSON.stringify({ ok: false, error: en ? "Unknown tool." : "Herramienta desconocida." });
  };

  while (steps < maxSteps) {
    if (input.signal?.aborted) break;
    const response = await input.call(messages, defs);
    const calls = response.toolCalls ?? [];
    const report = calls.find((call) => call.name.trim().toLowerCase() === "report");
    if (report) return { findings: argText(report.arguments ?? {}, "findings", "message", "text") || response.text.trim(), steps, read, partial: false };
    if (calls.length === 0) {
      if (response.text.trim()) return { findings: response.text.trim(), steps, read, partial: false };
      break;
    }
    messages.push({ role: "assistant", content: response.text ?? "", toolCalls: calls });
    for (const call of calls) {
      steps += 1;
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: steps > maxSteps ? JSON.stringify({ ok: false, error: "limit" }) : await runTool(call) });
    }
  }
  // Out of steps: one last call that may only report, so what was read is not lost.
  messages.push({
    role: "user",
    content: en
      ? "No more tool calls. Call report now with what you found, citing path:line, and say what is still unconfirmed."
      : "No quedan más llamadas. Llama ya a report con lo que encontraste, citando ruta:línea, y di qué queda sin confirmar.",
  });
  const last = await input.call(messages, defs.filter((tool) => tool.name === "report"));
  const report = (last.toolCalls ?? []).find((call) => call.name.trim().toLowerCase() === "report");
  const findings = (report ? argText(report.arguments ?? {}, "findings", "message", "text") : "") || last.text.trim();
  return { findings: findings || (en ? "No findings." : "Sin hallazgos."), steps, read, partial: true };
}

function otherAliases(input: InvestigateInput): string[] {
  return input.aliases.filter((alias) => alias !== input.alias);
}
