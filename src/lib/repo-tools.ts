import type { Locale } from "@/lib/i18n";
import type { ToolDef } from "@/lib/types";

/** One line that matched a code search. */
export type CodeMatch = { path: string; line?: number; text: string };

export type CodeSearchResult = { matches: CodeMatch[]; truncated?: boolean; error?: string };

/** Searches the whole repository, including files that were not imported. The token stays on the server. */
export type SearchRepo = (query: string, options?: { pathPrefix?: string }) => Promise<CodeSearchResult>;

export const MAX_SEARCH_MATCHES = 40;
export const MAX_MATCHES_PER_FILE = 4;
export const MAX_QUERY_CHARS = 120;
const SNIPPET_CHARS = 200;

export function cleanQuery(value: unknown): string {
  if (typeof value !== "string") return "";
  const query = value.replace(/[\u0000-\u001f]/g, " ").trim();
  return query.slice(0, MAX_QUERY_CHARS);
}

function snippet(line: string): string {
  const trimmed = line.trim();
  return trimmed.length > SNIPPET_CHARS ? trimmed.slice(0, SNIPPET_CHARS - 1) + "…" : trimmed;
}

/** Plain, case-insensitive search over the files already in the project. */
export function searchLoadedFiles(
  files: { name: string; content: string; encoding?: string }[],
  query: string,
  options: { pathPrefix?: string; limit?: number } = {},
): CodeSearchResult {
  const needle = query.toLowerCase();
  if (!needle) return { matches: [] };
  const limit = options.limit ?? MAX_SEARCH_MATCHES;
  const prefix = options.pathPrefix?.replace(/^\.?\/+/, "") ?? "";
  const matches: CodeMatch[] = [];
  let truncated = false;
  for (const file of files) {
    if (file.encoding === "base64" || file.content.includes("\0")) continue;
    if (prefix && !file.name.startsWith(prefix)) continue;
    if (file.name.toLowerCase().includes(needle)) {
      if (matches.length >= limit) {
        truncated = true;
        break;
      }
      matches.push({ path: file.name, text: "(nombre de archivo)" });
    }
    if (!file.content.toLowerCase().includes(needle)) continue;
    const lines = file.content.split("\n");
    let inFile = 0;
    for (let index = 0; index < lines.length; index += 1) {
      if (!lines[index]!.toLowerCase().includes(needle)) continue;
      if (matches.length >= limit) {
        truncated = true;
        break;
      }
      if (inFile >= MAX_MATCHES_PER_FILE) {
        truncated = true;
        break;
      }
      matches.push({ path: file.name, line: index + 1, text: snippet(lines[index]!) });
      inFile += 1;
    }
    if (matches.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { matches, ...(truncated ? { truncated: true } : {}) };
}

/** File names of files that stayed on GitHub. A path match is cheap and needs no network. */
export function searchRemotePaths(paths: string[], query: string, limit = 15): CodeMatch[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  const out: CodeMatch[] = [];
  for (const path of paths) {
    if (!path.toLowerCase().includes(needle)) continue;
    out.push({ path, text: "(nombre de archivo, en GitHub)" });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Real paths that look like a path that does not exist, matched by its last folders and file name.
 * Small models often guess a path from a URL; this points them at the real file.
 */
export function suggestPaths(requested: string, candidates: string[], limit = 3): string[] {
  const parts = requested.split(/[/:]/).filter(Boolean);
  for (let size = Math.min(parts.length, 4); size >= 1; size -= 1) {
    const tail = parts.slice(-size).join("/");
    const found = candidates.filter((path) => path !== requested && (path === tail || path.endsWith("/" + tail) || path.endsWith(":" + tail)));
    if (found.length > 0 && found.length <= (size === 1 ? 3 : 6)) return found.slice(0, limit);
  }
  return [];
}

export function mergeMatches(groups: CodeMatch[][], limit = MAX_SEARCH_MATCHES): { matches: CodeMatch[]; truncated: boolean } {
  const seen = new Set<string>();
  const matches: CodeMatch[] = [];
  let total = 0;
  for (const group of groups) {
    for (const match of group) {
      const key = match.path + ":" + (match.line ?? "") + ":" + match.text;
      if (seen.has(key)) continue;
      seen.add(key);
      total += 1;
      if (matches.length < limit) matches.push(match);
    }
  }
  return { matches, truncated: total > matches.length };
}

export type LineWindow = { text: string; totalLines: number; from: number; to: number; more: boolean };

function positiveInt(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 1) return undefined;
  return Math.floor(parsed);
}

/**
 * A window of a long file, by lines, never past the character limit.
 * Without start_line it starts at line 1. "more" tells the model to keep reading.
 */
export function readLineWindow(content: string, startLine: unknown, lineCount: unknown, charLimit: number, numbered = false): LineWindow {
  const lines = content.split("\n");
  const totalLines = lines.length;
  const from = Math.min(positiveInt(startLine) ?? 1, totalLines);
  const wanted = positiveInt(lineCount);
  let to = wanted ? Math.min(totalLines, from + wanted - 1) : totalLines;
  let size = 0;
  for (let index = from - 1; index < to; index += 1) {
    size += lines[index]!.length + 1 + (numbered ? String(index + 1).length + 2 : 0);
    if (size > charLimit) {
      to = Math.max(from, index);
      break;
    }
  }
  const slice = lines.slice(from - 1, to);
  const text = numbered ? slice.map((line, offset) => from + offset + "| " + line).join("\n") : slice.join("\n");
  return { text, totalLines, from, to, more: to < totalLines };
}

const NUMBERED_LINE = /^\s*\d{1,6}\| ?/;

/** Removes "12| " prefixes copied from read_file. Null unless every non-empty line has one. */
export function stripLineNumbers(text: string, minLines = 1): string | null {
  const lines = text.split("\n");
  const filled = lines.filter((line) => line.trim().length > 0);
  if (filled.length < minLines || !filled.every((line) => NUMBERED_LINE.test(line))) return null;
  return lines.map((line) => line.replace(NUMBERED_LINE, "")).join("\n");
}

export type EditOutcome = { ok: true; content: string; replaced: number } | { ok: false; code: "empty" | "not_found" | "ambiguous" | "same"; count?: number };

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

/**
 * Replaces one exact piece of a file. The piece must appear once, unless replaceAll is set.
 * Files keep their own line endings: a CRLF file is matched and written with CRLF.
 */
export function applyTextEdit(content: string, oldText: string, newText: string, replaceAll = false): EditOutcome {
  if (!oldText) return { ok: false, code: "empty" };
  if (oldText === newText) return { ok: false, code: "same" };
  const crlf = content.includes("\r\n");
  const find = crlf && !oldText.includes("\r\n") ? oldText.replace(/\n/g, "\r\n") : oldText;
  const replacement = crlf && !newText.includes("\r\n") ? newText.replace(/\n/g, "\r\n") : newText;
  const count = countOccurrences(content, find);
  if (count === 0) {
    // The model may have copied read_file's line numbers. Try again without them.
    const bare = stripLineNumbers(oldText);
    if (bare && bare !== oldText) return applyTextEdit(content, bare, stripLineNumbers(newText) ?? newText, replaceAll);
    return { ok: false, code: "not_found" };
  }
  if (count > 1 && !replaceAll) return { ok: false, code: "ambiguous", count };
  const next = replaceAll ? content.split(find).join(replacement) : content.replace(find, () => replacement);
  return { ok: true, content: next, replaced: replaceAll ? count : 1 };
}

export function editErrorMessage(locale: Locale, outcome: Exclude<EditOutcome, { ok: true }>): string {
  if (locale === "en") {
    if (outcome.code === "not_found") return "old_text is not in the file. Read the exact lines again and copy them as they are.";
    if (outcome.code === "ambiguous") return "old_text appears " + outcome.count + " times. Add a few surrounding lines so it appears once.";
    if (outcome.code === "same") return "old_text and new_text are the same. Nothing to change.";
    return "old_text is empty.";
  }
  if (outcome.code === "not_found") return "old_text no está en el archivo. Vuelve a leer esas líneas y cópialas tal cual.";
  if (outcome.code === "ambiguous") return "old_text aparece " + outcome.count + " veces. Añade unas líneas de alrededor para que aparezca una sola vez.";
  if (outcome.code === "same") return "old_text y new_text son iguales. No hay nada que cambiar.";
  return "old_text está vacío.";
}

/** The optional "repo" argument in projects with several repos. */
export function repoArgProperty(locale: Locale, aliases: string[]) {
  return {
    type: "string",
    enum: aliases,
    description:
      locale === "en"
        ? "Optional. Which repository (" + aliases.join(", ") + "). Same as the «name:» path prefix."
        : "Opcional. Qué repositorio (" + aliases.join(", ") + "). Equivale al prefijo «nombre:» en la ruta.",
  };
}

export function readRangeProperties(locale: Locale) {
  return {
    start_line: {
      type: "number",
      description: locale === "en" ? "Optional. First line to read, for long files." : "Opcional. Primera línea que leer, para archivos largos.",
    },
    line_count: {
      type: "number",
      description: locale === "en" ? "Optional. How many lines to read." : "Opcional. Cuántas líneas leer.",
    },
  };
}

export function repoToolDefs(locale: Locale, filename: { type: string; description: string }): ToolDef[] {
  if (locale === "en") {
    return [
      {
        name: "search_code",
        description: "Search the code for a word or short phrase, including files still on GitHub. Returns file paths and line numbers. Search before reading.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "A word or short exact phrase, such as a function name" },
            path_prefix: { type: "string", description: "Optional folder to search in, such as lib/" },
          },
          required: ["query"],
        },
      },
      {
        name: "edit_file",
        description: "Change one exact piece of a file without rewriting it. Use it for long files. old_text must appear once.",
        parameters: {
          type: "object",
          properties: {
            filename,
            old_text: { type: "string", description: "The exact current text, copied from read_file without the line numbers" },
            new_text: { type: "string", description: "The text that replaces it" },
            summary: { type: "string", description: "One sentence about what changed" },
          },
          required: ["filename", "old_text", "new_text", "summary"],
        },
      },
    ];
  }
  return [
    {
      name: "search_code",
      description: "Busca una palabra o frase corta en el código, también en archivos que siguen en GitHub. Devuelve rutas y números de línea. Busca antes de leer.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Una palabra o frase exacta corta, como el nombre de una función" },
          path_prefix: { type: "string", description: "Opcional. Carpeta donde buscar, como lib/" },
        },
        required: ["query"],
      },
    },
    {
      name: "edit_file",
      description: "Cambia un trozo exacto de un archivo sin reescribirlo entero. Úsalo en archivos largos. old_text tiene que aparecer una sola vez.",
      parameters: {
        type: "object",
        properties: {
          filename,
          old_text: { type: "string", description: "El texto actual exacto, copiado de read_file sin los números de línea" },
          new_text: { type: "string", description: "El texto que lo sustituye" },
          summary: { type: "string", description: "Una frase con lo que cambió" },
        },
        required: ["filename", "old_text", "new_text", "summary"],
      },
    },
  ];
}

export function repoToolGuide(locale: Locale): string {
  if (locale === "en") {
    return [
      "- search_code: find where something is defined or used, across the whole repository. Use it before reading.",
      "- read_file accepts start_line and line_count for long files. Each answer says the total lines and if there is more.",
      "- read_file shows each line with its number in front («12| code»). The number is not part of the file: never copy it into write_file or edit_file; use it to cite «file:line».",
      "- edit_file: change one exact piece of a file. Prefer it to write_file for files that already exist, above all long ones.",
      "- When you answer about the code, cite the files and lines you read. If you did not read it, say so.",
    ].join("\n");
  }
  return [
    "- search_code: encuentra dónde se define o se usa algo en todo el repositorio. Úsalo antes de leer.",
    "- read_file acepta start_line y line_count para archivos largos. Cada respuesta dice el total de líneas y si queda más.",
    "- read_file muestra cada línea con su número delante («12| código»). Ese número no es parte del archivo: no lo copies nunca en write_file ni edit_file; úsalo para citar «archivo:línea».",
    "- edit_file: cambia un trozo exacto de un archivo. Úsalo en vez de write_file en archivos que ya existen, sobre todo si son largos.",
    "- Cuando respondas sobre el código, cita los archivos y líneas que leíste. Si no lo leíste, dilo.",
  ].join("\n");
}
