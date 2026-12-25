import { extensionOf } from "@/lib/files";
import type { Locale, MessageKey } from "@/lib/i18n";
import type { BudgetTier, Settings } from "@/lib/types";

/**
 * Limits that keep several AIs from auditing each other in circles.
 * Everything here is plain code: no extra model calls and no new spend.
 */

/** Review rounds per task. One round is the default; raise it only on purpose. */
export const MAX_REVIEW_ROUNDS = 1;
/** The reviewer may list at most this many concrete faults. */
export const MAX_REVIEW_FAULTS = 5;
/** Two passes this alike (0 to 1) count as "nothing meaningful changed". */
export const NO_CHANGE_SIMILARITY = 0.97;
/** One fault, clipped so a long rant cannot sneak in as a list item. */
const FAULT_CHARS = 280;

export type StopReason = "no_change" | "limit";

export type ReviewNote = {
  /** Review round in progress or finished, starting at 1. */
  round?: number;
  max?: number;
  stopped?: StopReason;
};

/** Plain-words labels for the strip: "Review 1 of 1" and, when a rule fired, why it stopped. */
export function reviewNoteLabels(note: ReviewNote): { key: MessageKey; params?: Record<string, string | number> }[] {
  const out: { key: MessageKey; params?: Record<string, string | number> }[] = [];
  if (note.round && note.max) out.push({ key: "orchestraReviewRound", params: { round: note.round, max: note.max } });
  if (note.stopped === "no_change") out.push({ key: "orchestraStoppedNoChange" });
  else if (note.stopped === "limit") out.push({ key: "orchestraStoppedLimit" });
  return out;
}

/* ------------------------------ what is worth reviewing ------------------------------ */

const CODE_AND_DATA = new Set([
  "js", "jsx", "ts", "tsx", "mjs", "cjs", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "cs", "php", "sh", "sql",
  "html", "css", "scss", "vue", "svelte", "json", "yaml", "yml", "toml", "xml", "csv", "tsv", "ipynb", "env.example",
]);

/**
 * Review pays off when there is something to check: code, data, or text with
 * figures, tables or code blocks. A short prose answer does not need a second model.
 */
export function isVerifiableWrite(name: string, content: string): boolean {
  const ext = extensionOf(name);
  if (CODE_AND_DATA.has(ext)) return true;
  return isVerifiableAnswer(content);
}

/**
 * True when a chat deliverable (no file written) contains structured, checkable content:
 * code blocks, Markdown tables, multiple section headings, or concrete figures/comparisons.
 * Short prose replies ("Done.", "Hello!") return false so we never waste a review pass.
 */
export function isVerifiableAnswer(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return false;
  if (/\x60\x60\x60/.test(trimmed)) return true;
  if (/^\s*\|.+\|\s*$/m.test(trimmed) && /^\s*\|?\s*:?-{3,}/m.test(trimmed)) return true;
  const headings = trimmed.match(/^#{1,4}\s+\S/gm) ?? [];
  if (headings.length >= 2) return true;
  const figures = trimmed.match(/\d[\d.,]*/g) ?? [];
  if (figures.length >= 5) return true;
  const listItems = trimmed.match(/^\s*(?:[-*•]|\d+[.)])\s+\S/gm) ?? [];
  return listItems.length >= 2 && figures.length >= 2;
}

/* ------------------------------ the reviewer's answer ------------------------------ */

export function reviewPrompt(locale: Locale, goal: string, attached: string, draftAnswer?: string): string {
  const answer = draftAnswer?.trim() ?? "";
  if (locale === "en") {
    return [
      "Goal:",
      goal,
      "",
      "Files:",
      attached || "(none)",
      ...(answer ? ["", "Proposed answer:", answer] : []),
      "",
      "Check the result against the goal and source files. Reply in exactly one of these two ways:",
      "1) The single word OK, if all required facts, numbers, names, dates, sections/headings, and format are present and accurate.",
      "2) A list of at most " + MAX_REVIEW_FAULTS + " concrete faults, one per line starting with '- '. List ONLY clear factual errors, wrong/missing numbers, dates, names, or required sections/format, or a meta-summary that omits the requested content.",
      "Never flag harmless wording, column-header names, or style preferences. Do not write a report, praise, or optional ideas. Do not rewrite the file or full answer.",
      "If there are source files, flag it when the proposed answer cites none of them by exact file name, and flag any claim that a file was corrected, updated or rewritten when the goal did not ask to edit files.",
      "Check the source files for issues the proposed answer missed, and list each missed issue with its file name.",
      "Judge only the content against the goal and source files. How the work was done (who did it, whether it was delegated, which files were read) is not a fault.",
    ].join("\n");
  }
  return [
    "Objetivo:",
    goal,
    "",
    "Archivos:",
    attached || "(ninguno)",
    ...(answer ? ["", "Respuesta propuesta:", answer] : []),
    "",
    "Compara el resultado con el objetivo y los archivos fuente. Responde exactamente de una de estas dos formas:",
    "1) La palabra OK, si todos los datos, cifras, nombres, fechas, secciones/títulos y formato pedidos están presentes y son correctos.",
    "2) Una lista de como máximo " + MAX_REVIEW_FAULTS + " fallos concretos, uno por línea empezando por '- '. Lista SOLO errores factuales claros, cifras/fechas/nombres/secciones omitidos o incorrectos, formato distinto al pedido o un meta-resumen que omita el contenido pedido.",
    "No señales preferencias de redacción, nombres de columnas ni estilo. Nada de informes, elogios ni ideas opcionales. No reescribas el archivo ni la respuesta completa.",
    "Si hay archivos fuente, señálalo cuando la respuesta propuesta no cite ninguno por su nombre exacto, y señala cualquier afirmación de que un archivo se ha corregido, actualizado o reescrito cuando el objetivo no pedía editar archivos.",
    "Revisa los archivos fuente por si hay problemas que la respuesta propuesta haya pasado por alto, y enumera cada problema omitido con su nombre de archivo.",
    "Juzga solo el contenido frente al objetivo y los archivos fuente. Cómo se hizo el trabajo (quién lo hizo, si se delegó o qué archivos se leyeron) no es un fallo.",
  ].join("\n");
}

export function reviewerRole(locale: Locale): string {
  return locale === "en"
    ? "You are a reviewer. Answer only OK, or a short list of concrete faults. No reports, no style advice."
    : "Eres revisor. Responde solo OK, o una lista corta de fallos concretos. Sin informes ni consejos de estilo.";
}

/** Notes → at most MAX_REVIEW_FAULTS short faults, one per line, each starting with "- ". */
export function limitFaults(notes: string): string[] {
  const lines = notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length > 1 && /[\p{L}\p{N}]/u.test(line));
  let items = lines;
  if (items.length <= 1) {
    const sentences = notes
      .replace(/\s+/g, " ")
      .split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡0-9])/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 1 && /[\p{L}\p{N}]/u.test(sentence));
    if (sentences.length > items.length) items = sentences;
  }
  return items.slice(0, MAX_REVIEW_FAULTS).map((item) => (item.length > FAULT_CHARS ? item.slice(0, FAULT_CHARS - 1) + "…" : item));
}

export type FaultsParse = { status: "ok" } | { status: "faults"; faults: string[] } | { status: "unclear" };

/**
 * "OK" (alone, or as the first line with nothing after it) finishes the review.
 * Anything else is read as a short fault list. Empty output is unclear, never an approval.
 */
export function parseReviewAnswer(text: string): FaultsParse {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!clean) return { status: "unclear" };
  const lines = clean.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 1 && /^(ok|okay|vale|bien|listo|good|approved)[.!]?$/i.test(lines[0] ?? "")) return { status: "ok" };
  // Small local models approve in many ways ("**OK**", "Verdict: OK", "Cumple.", "Sin fallos", "No faults found"). A clear approval with no fault list is OK.
  const first = (lines[0] ?? "")
    .replace(/[*_`"'«»]/g, "")
    .replace(/^(?:verdict|result|review|revisión|resultado)\s*:\s*/i, "")
    .trim();
  const hasList = lines.some((line) => /^(?:[-*•]|\d+[.)])\s/.test(line));
  if (!hasList && APPROVAL.test(first)) return { status: "ok" };
  if (/^(ok|okay|vale)\b[.!:,]?$/i.test(first) && lines.length > 1 && lines.slice(1).every((line) => !/^(?:[-*•]|\d+[.)])\s/.test(line))) {
    // "OK" followed only by prose: the reviewer approved and then chatted. Do not start another pass for it.
    return { status: "ok" };
  }
  // A leading "OK" before a bulleted list is not a fault.
  const body = /^(ok|okay|vale)\b[.!:,]?$/i.test(first) ? lines.slice(1).join("\n") : clean;
  const faults = limitFaults(body);
  return faults.length ? { status: "faults", faults } : { status: "unclear" };
}

const APPROVAL =
  /^(ok|okay|vale|bien|listo|correcto|cumple|aprobado|todo bien|todo correcto|sin fallos|no hay fallos|ningún fallo|ninguno|good|approved|lgtm|looks good|all good|no faults|no issues|it does the job)\b/i;

/**
 * Faults about how the work was done rather than what the files say: who wrote it, whether a teammate was asked,
 * which files were read. Small models raise these often; they are never content faults, so they do not count.
 */
const PROCESS_FAULT =
  /(compañer|trabajador|deleg|se (le )?pidió|no se (ha )?(pedido|solicitado|realizado|leído|leido)|no ha(?:s)? leído|leer el archivo|herramienta|el proceso|teammate|worker|delegat|was not asked|wasn't asked|not read|did not read|didn't read|the tool|the process)/i;

export function isProcessFault(fault: string): boolean {
  return PROCESS_FAULT.test(fault);
}

/** Keeps only faults about the content. */
export function contentFaults(faults: string[]): string[] {
  return faults.filter((fault) => !isProcessFault(fault));
}

export function formatFaults(faults: string[]): string {
  return faults.map((fault) => "- " + fault).join("\n");
}

/* ------------------------------ "nothing changed" stop rule ------------------------------ */

function tokens(text: string): string[] {
  return text.toLowerCase().split(/\s+/).filter(Boolean);
}

function grams(words: string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (words.length === 0) return out;
  if (words.length === 1) {
    out.set(words[0] ?? "", 1);
    return out;
  }
  for (let index = 0; index < words.length - 1; index += 1) {
    const key = words[index] + " " + words[index + 1];
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** 0 to 1: how much two texts share, counting pairs of consecutive words (Dice). Order matters a little. */
export function textSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const left = grams(tokens(a));
  const right = grams(tokens(b));
  let total = 0;
  for (const count of left.values()) total += count;
  for (const count of right.values()) total += count;
  if (total === 0) return 1;
  let shared = 0;
  for (const [key, count] of left) shared += Math.min(count, right.get(key) ?? 0);
  return (2 * shared) / total;
}

export function createPassTracker(threshold: number = NO_CHANGE_SIMILARITY) {
  const last = new Map<string, string>();
  return {
    /**
     * Record one pass (a saved file version or a teammate's answer).
     * True when it is almost identical to the previous pass for the same key.
     */
    observe(key: string, text: string): boolean {
      const previous = last.get(key);
      last.set(key, text);
      if (previous === undefined) return false;
      return textSimilarity(previous, text) >= threshold;
    },
  };
}

/* ------------------------------ Económico profile ------------------------------ */

/**
 * Choosing Económico turns the second-model review off. Turning it on again
 * later is the person's explicit choice and is kept.
 */
export function withTierReviewRule(settings: Settings, tier: BudgetTier): Settings {
  return { ...settings, budgetTier: tier, ...(tier === "economico" ? { reviewWithSecondModel: false } : {}) };
}
