/**
 * Finds mentions of the project's own files inside an answer, so the chat can show
 * «Fuentes citadas» pills that open the file. Pure and conservative: a mention only
 * counts when it names a real project file (full path or file name), never a URL,
 * and very short or everyday names only count when clearly written as a file.
 */

export type CitationFileRef = { name: string };

export type CitedFile = {
  /** Stored project file name (may be a relative path such as docs/protocolo.md). */
  name: string;
  /** Where it was first mentioned in the text. */
  index: number;
  /** Nearby location hints, such as «p. 4» or «sección 2». */
  hints: string[];
};

export type CitationScan = {
  cited: CitedFile[];
  /** Clearly formatted file references that are not in the project right now. */
  missing: string[];
};

const FILE_EXT =
  "pdf|docx?|odt|rtf|txt|md|markdown|csv|tsv|xlsx?|ods|pptx?|json|ya?ml|xml|html?|tex|py|ipynb|png|jpe?g|gif|webp|svg|zip";

const FILE_LIKE = new RegExp(`^[\\w\\-. /()áéíóúüñÁÉÍÓÚÜÑ]+\\.(${FILE_EXT})$`, "i");

const WORD = /[\p{L}\p{N}_]/u;

function baseName(path: string): string {
  const clean = path.replace(/\\/g, "/");
  return clean.slice(clean.lastIndexOf("/") + 1);
}

function stemOf(base: string): string {
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function hasExtension(base: string): boolean {
  return base.lastIndexOf(".") > 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^$\{}()|[\]\\]/g, "\\$&");
}

/** Ranges of the text that belong to a web address, which never count as project files. */
function urlRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const re = /\b(?:https?:\/\/|www\.|ftp:\/\/)[^\s<>"'`]+/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) ranges.push([match.index, match.index + match[0].length]);
  return ranges;
}

function inRanges(ranges: [number, number][], start: number, end: number): boolean {
  return ranges.some(([a, b]) => start < b && end > a);
}

function isWrapped(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 2), start);
  const after = text.slice(end, end + 2);
  const open = /[`"'\[«(\u201c\u2018]$/;
  const close = /^[`"'\]»),. ;:\u201d\u2019]/;
  return open.test(before) && (close.test(after) || after === "");
}

/** Everyday words that could be a file name without its extension. */
const COMMON_STEMS = new Set([
  "index", "readme", "notes", "notas", "datos", "data", "main", "test", "tests", "todo", "config", "info", "file",
  "archivo", "documento", "document", "report", "informe", "resumen", "summary", "plan", "lista", "list", "tabla",
  "table", "texto", "text", "carta", "letter", "paper", "draft", "borrador", "final", "nuevo", "new", "output",
  "result", "results", "resultados", "chat", "home", "about", "style", "styles", "script", "page", "pages",
]);

type Candidate = { file: string; needle: string; strict: boolean; caseSensitive: boolean };

function candidatesFor(files: readonly CitationFileRef[]): Candidate[] {
  const bases = new Map<string, number>();
  for (const file of files) {
    const key = baseName(file.name).toLowerCase();
    bases.set(key, (bases.get(key) ?? 0) + 1);
  }
  const stems = new Map<string, number>();
  for (const file of files) {
    const key = stemOf(baseName(file.name)).toLowerCase();
    stems.set(key, (stems.get(key) ?? 0) + 1);
  }
  const out: Candidate[] = [];
  for (const file of files) {
    const name = file.name.trim();
    if (!name) continue;
    const base = baseName(name);
    out.push({ file: name, needle: name, strict: false, caseSensitive: false });
    if (base !== name && (bases.get(base.toLowerCase()) ?? 0) === 1) {
      out.push({ file: name, needle: base, strict: false, caseSensitive: false });
    }
    // Without the extension: only distinctive names, written with the same capitals (e.g. «Protocolo_ensayo»).
    const stem = stemOf(base);
    const distinctive =
      hasExtension(base) &&
      stem.length >= 6 &&
      !COMMON_STEMS.has(stem.toLowerCase()) &&
      (/[\d_\-]/.test(stem) || /[A-ZÁÉÍÓÚÑ]/.test(stem) || stem.length >= 10) &&
      (stems.get(stem.toLowerCase()) ?? 0) === 1;
    if (distinctive) out.push({ file: name, needle: stem, strict: true, caseSensitive: true });
    if (!hasExtension(base) && base.length < 4) {
      // Very short names without extension: only when clearly written as a file.
      for (const item of out) if (item.file === name) item.strict = true;
    }
  }
  // Longest needles first so a full path wins over its base name.
  return out.sort((a, b) => b.needle.length - a.needle.length);
}

const HINT_PATTERNS: RegExp[] = [
  /\b(?:p|pp|pág|págs|pag|pags|página|páginas|page|pages)\.?\s?\d+(?:\s?[-–]\s?\d+)?\b/giu,
  /§\s?\d+(?:\.\d+)*/g,
  /\b(?:sección|seccion|section|apartado|capítulo|capitulo|chapter|anexo|annex|appendix|apéndice|tabla|table|figura|figure|fig\.|línea|linea|line)\s?\d+(?:\.\d+)*/giu,
];

/** Location hints that follow a mention, stopping before the next cited file or sentence end. */
function hintsAfter(text: string, end: number, limit: number): string[] {
  let window = text.slice(end, Math.min(text.length, end + 60, limit));
  const cut = window.search(/\n|;|[.!?]\s+(?=[A-ZÁÉÍÓÚÑ¿¡«\"])/);
  if (cut >= 0) window = window.slice(0, cut + 1);
  const hints: { at: number; text: string }[] = [];
  for (const pattern of HINT_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(window))) {
      hints.push({ at: match.index, text: match[0].replace(/\s+/g, " ").trim() });
    }
  }
  hints.sort((a, b) => a.at - b.at);
  const out: string[] = [];
  for (const hint of hints) {
    if (!out.includes(hint.text)) out.push(hint.text);
    if (out.length >= 3) break;
  }
  return out;
}

function boundaryOk(text: string, start: number, end: number, needleHasSlash: boolean): boolean {
  const before = start > 0 ? text[start - 1]! : "";
  const after = end < text.length ? text[end]! : "";
  if (before) {
    if (WORD.test(before)) return false;
    // A longer path that ends with this name is a different file, unless the needle is itself a path.
    if ((before === "/" || before === "\\") && !needleHasSlash) return false;
    if (before === "." && start > 1 && WORD.test(text[start - 2]!)) return false;
  }
  if (after) {
    if (WORD.test(after)) return false;
    // «contrato.pdf.bak» is not «contrato.pdf».
    if (after === "." && end + 1 < text.length && /[\p{L}\p{N}]/u.test(text[end + 1]!)) return false;
  }
  return true;
}

/** Files of the project mentioned in `text`, deduplicated, in order of first mention. */
export function findCitedFiles(text: string, files: readonly CitationFileRef[]): CitedFile[] {
  if (!text || files.length === 0) return [];
  const urls = urlRanges(text);
  const taken: { start: number; end: number; file: string }[] = [];
  const overlaps = (start: number, end: number) => taken.some((item) => start < item.end && end > item.start);

  for (const candidate of candidatesFor(files)) {
    const re = new RegExp(escapeRegExp(candidate.needle), candidate.caseSensitive ? "g" : "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
      const start = match.index;
      const end = start + match[0].length;
      if (overlaps(start, end) || inRanges(urls, start, end)) continue;
      if (!boundaryOk(text, start, end, candidate.needle.includes("/"))) continue;
      if (candidate.strict && !isWrapped(text, start, end)) continue;
      taken.push({ start, end, file: candidate.file });
    }
  }

  taken.sort((a, b) => a.start - b.start);
  const found = new Map<string, CitedFile>();
  taken.forEach((mention, index) => {
    const next = taken[index + 1]?.start ?? text.length;
    const hints = hintsAfter(text, mention.end, next);
    const existing = found.get(mention.file);
    if (!existing) found.set(mention.file, { name: mention.file, index: mention.start, hints });
    else for (const hint of hints) if (!existing.hints.includes(hint) && existing.hints.length < 3) existing.hints.push(hint);
  });
  return [...found.values()].sort((a, b) => a.index - b.index);
}

function normalizeRef(value: string): string {
  return value.trim().replace(/^\.\//, "").replace(/\\/g, "/").toLowerCase();
}

/**
 * File references written clearly as files (in `code`, [brackets], «quotes» or as a Markdown link)
 * that do not match any file currently in the project.
 */
export function findMissingFileReferences(text: string, files: readonly CitationFileRef[]): string[] {
  if (!text) return [];
  const known = new Set<string>();
  for (const file of files) {
    known.add(normalizeRef(file.name));
    known.add(normalizeRef(baseName(file.name)));
  }
  const urls = urlRanges(text);
  const out: string[] = [];
  const seen = new Set<string>();
  const patterns = [/`([^\n`]{1,160})`/g, /\[([^\]\n]{1,160})\](?!\()/g, /«([^»\n]{1,160})»/g, /\]\(([^)\s\n]{1,200})\)/g];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      const raw = (match[1] ?? "").trim().replace(/^(?:archivo|file|fichero)\s*:\s*/i, "");
      if (!raw || !FILE_LIKE.test(raw) || /\s{2,}/.test(raw)) continue;
      if (inRanges(urls, match.index, match.index + match[0].length) || /^(?:https?:|www\.)/i.test(raw)) continue;
      const key = normalizeRef(raw);
      if (known.has(key) || known.has(normalizeRef(baseName(raw)))) continue;
      // A path whose base name is a project file counts as found.
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(raw);
    }
  }
  return out;
}

export function scanCitations(text: string, files: readonly CitationFileRef[]): CitationScan {
  return { cited: findCitedFiles(text, files), missing: findMissingFileReferences(text, files) };
}

/** Quick check used to decide whether an answer shows the «Fuentes citadas» strip. */
export function hasCitations(text: string, files: readonly CitationFileRef[]): boolean {
  return findCitedFiles(text, files).length > 0;
}
