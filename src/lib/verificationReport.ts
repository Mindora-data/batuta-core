import type { Locale } from "@/lib/i18n";
import type { Activity } from "@/lib/types";
import { findCitedFiles, findMissingFileReferences, type CitedFile } from "@/lib/citations";
import { projectSlug } from "@/lib/zip";

/**
 * Builds the «Informe de verificación»: a plain, self-contained dossier of one conversation
 * (request, project rules, files and cited sources, who did what, the Reviewer's checks and the final answer).
 * It only reports what the conversation actually recorded; nothing is invented.
 */

export type ReportFile = { name: string; size?: number };

/** The parts of a chat message the report needs (the local chat keeps no timestamps). */
export type ReportMessage = {
  id?: string;
  createdAt?: number;
  role: "user" | "leader";
  content: string;
  activities?: Activity[];
  unchecked?: boolean;
};

export type VerificationReportInput = {
  projectName: string;
  rules?: string;
  files: readonly ReportFile[];
  messages: readonly ReportMessage[];
  locale: Locale;
  generatedAt?: number;
  /** Optional plain summary of what Batuta understood (project brief goal). */
  briefGoal?: string;
};

export type TraceStepKind = "read" | "list" | "delegate" | "revision" | "review" | "write" | "decision" | "notice";

export type TraceStep = {
  kind: TraceStepKind;
  /** Plain description, as recorded in the conversation. */
  label: string;
  file?: string;
  detail?: string;
  /** AI or provider named in the recorded label, when there is one. */
  who?: string;
};

export type ReportTurn = {
  number: number;
  request: string;
  steps: TraceStep[];
  answers: { text: string; unchecked: boolean; cited: CitedFile[] }[];
};

export type VerificationReport = {
  locale: Locale;
  projectName: string;
  generatedAt: number;
  dateText: string;
  briefGoal?: string;
  requests: string[];
  rules: string;
  files: { name: string; cited: boolean; hints: string[] }[];
  citedFiles: CitedFile[];
  missingReferences: string[];
  turns: ReportTurn[];
  stepCount: number;
  reviewCount: number;
  delegationCount: number;
  hasReviewer: boolean;
  uncheckedAnswers: number;
};

const REVIEW_LABEL = /^(?:Revisando con|Reviewing with)\s+(.+?)(?:…|\.\.\.)?$/i;
const DELEGATE_LABEL = /^(?:Delegó a|Delegated to|Pidió una revisión a|Asked)\s+(.+?)(?:\s+for a revision)?$/i;

function stepKind(activity: Activity): TraceStepKind {
  if (activity.kind === "revision") return REVIEW_LABEL.test(activity.label.trim()) ? "review" : "revision";
  if (activity.kind === "delegate") return "delegate";
  if (activity.kind === "read_file") return "read";
  if (activity.kind === "list_files") return "list";
  if (activity.kind === "write_file") return "write";
  if (activity.kind === "decision") return "decision";
  return "notice";
}

function whoOf(activity: Activity, kind: TraceStepKind): string | undefined {
  const label = activity.label.trim();
  if (kind === "review") return REVIEW_LABEL.exec(label)?.[1]?.trim();
  if (kind === "delegate" || kind === "revision") return DELEGATE_LABEL.exec(label)?.[1]?.trim();
  return undefined;
}

export function formatReportDate(ts: number, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "es-ES", {
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString();
  }
}

export function buildVerificationReport(input: VerificationReportInput): VerificationReport {
  const locale = input.locale;
  const generatedAt = input.generatedAt ?? Date.now();
  const turns: ReportTurn[] = [];
  let current: ReportTurn | null = null;
  const requests: string[] = [];

  for (const message of input.messages) {
    if (message.role === "user") {
      requests.push(message.content.trim());
      current = { number: turns.length + 1, request: message.content.trim(), steps: [], answers: [] };
      turns.push(current);
      continue;
    }
    if (!current) {
      current = { number: turns.length + 1, request: "", steps: [], answers: [] };
      turns.push(current);
    }
    for (const activity of message.activities ?? []) {
      const kind = stepKind(activity);
      const who = whoOf(activity, kind);
      current.steps.push({
        kind,
        label: activity.label.trim(),
        ...(activity.filename ? { file: activity.filename } : {}),
        ...(activity.detail?.trim() ? { detail: activity.detail.trim() } : {}),
        ...(who ? { who } : {}),
      });
    }
    if (message.content.trim()) {
      current.answers.push({
        text: message.content.trim(),
        unchecked: message.unchecked === true,
        cited: findCitedFiles(message.content, input.files),
      });
    }
  }

  const answerTexts = turns.flatMap((turn) => turn.answers.map((answer) => answer.text));
  const citedMap = new Map<string, CitedFile>();
  for (const text of answerTexts) {
    for (const cited of findCitedFiles(text, input.files)) {
      const existing = citedMap.get(cited.name);
      if (!existing) citedMap.set(cited.name, { ...cited, hints: [...cited.hints] });
      else for (const hint of cited.hints) if (!existing.hints.includes(hint) && existing.hints.length < 3) existing.hints.push(hint);
    }
  }
  const missing = new Set<string>();
  for (const text of answerTexts) for (const ref of findMissingFileReferences(text, input.files)) missing.add(ref);

  const allSteps = turns.flatMap((turn) => turn.steps);
  const reviewCount = allSteps.filter((step) => step.kind === "review").length;

  return {
    locale,
    projectName: input.projectName.trim() || (locale === "en" ? "Untitled project" : "Proyecto sin nombre"),
    generatedAt,
    dateText: formatReportDate(generatedAt, locale),
    ...(input.briefGoal?.trim() ? { briefGoal: input.briefGoal.trim() } : {}),
    requests,
    rules: (input.rules ?? "").trim(),
    files: input.files.map((file) => ({
      name: file.name,
      cited: citedMap.has(file.name),
      hints: citedMap.get(file.name)?.hints ?? [],
    })),
    citedFiles: [...citedMap.values()],
    missingReferences: [...missing],
    turns,
    stepCount: allSteps.length,
    reviewCount,
    delegationCount: allSteps.filter((step) => step.kind === "delegate" || step.kind === "revision").length,
    hasReviewer: reviewCount > 0,
    uncheckedAnswers: turns.reduce((sum, turn) => sum + turn.answers.filter((answer) => answer.unchecked).length, 0),
  };
}

const TEXT = {
  es: {
    title: "Informe de verificación",
    project: "Proyecto",
    date: "Fecha",
    language: "Idioma",
    languageName: "Español",
    by: "Preparado con Batuta",
    objective: "Encargo",
    briefGoal: "Lo que Batuta entendió",
    noRequests: "No hay ningún encargo escrito en esta conversación.",
    requestN: (n: number) => `Encargo ${n}`,
    rules: "Reglas del proyecto aplicadas",
    noRules: "Este proyecto no tenía reglas escritas.",
    files: "Archivos del proyecto y fuentes citadas",
    noFiles: "Este proyecto no tenía archivos.",
    cited: "citado en las respuestas",
    notCited: "no citado en las respuestas",
    missing: "Archivos mencionados que no están en el proyecto",
    trace: "Qué hizo la orquesta, paso a paso",
    traceIntro: "Cada paso aparece tal como quedó registrado en la conversación.",
    turnN: (n: number) => `Encargo ${n}`,
    noSteps: "Esta respuesta no dejó pasos registrados: el Director contestó directamente.",
    noAnswerYet: "Todavía no hay respuesta a este encargo.",
    reviewNote: "Pasos de revisión registrados",
    noReview: "No hay pasos de revisión registrados en esta conversación.",
    unchecked: "Esta respuesta guardó archivos sin que una segunda IA los revisara.",
    result: "Resultado final",
    noResult: "Todavía no hay ninguna respuesta.",
    answerN: (n: number) => `Respuesta ${n}`,
    sources: "Fuentes citadas",
    kinds: {
      read: "Lectura",
      list: "Lista de archivos",
      delegate: "Encargo a una IA",
      revision: "Revisión pedida",
      review: "Revisor",
      write: "Archivo guardado",
      decision: "Decisión",
      notice: "Aviso",
    } as Record<TraceStepKind, string>,
    print: "Imprimir / Guardar PDF",
  },
  en: {
    title: "Verification report",
    project: "Project",
    date: "Date",
    language: "Language",
    languageName: "English",
    by: "Prepared with Batuta",
    objective: "Request",
    briefGoal: "What Batuta understood",
    noRequests: "There is no written request in this conversation.",
    requestN: (n: number) => `Request ${n}`,
    rules: "Project rules applied",
    noRules: "This project had no written rules.",
    files: "Project files and cited sources",
    noFiles: "This project had no files.",
    cited: "cited in the answers",
    notCited: "not cited in the answers",
    missing: "Mentioned files that are not in the project",
    trace: "What the orchestra did, step by step",
    traceIntro: "Each step appears exactly as it was recorded in the conversation.",
    turnN: (n: number) => `Request ${n}`,
    noSteps: "This answer left no recorded steps: the Director replied directly.",
    noAnswerYet: "There is no answer to this request yet.",
    reviewNote: "Recorded review steps",
    noReview: "No review steps are recorded in this conversation.",
    unchecked: "This answer saved files that no second AI checked.",
    result: "Final result",
    noResult: "There is no answer yet.",
    answerN: (n: number) => `Answer ${n}`,
    sources: "Cited sources",
    kinds: {
      read: "Read",
      list: "File list",
      delegate: "Task given to an AI",
      revision: "Revision asked",
      review: "Reviewer",
      write: "File saved",
      decision: "Decision",
      notice: "Note",
    } as Record<TraceStepKind, string>,
    print: "Print / Save as PDF",
  },
} as const;

/** Keeps user text from being read as Markdown formatting that changes the structure. */
function mdInline(text: string): string {
  return text.replace(/([\\`*_{}\[\]<>#])/g, "\\$1");
}

/** Puts multi-line content in a fenced block whose fence is longer than any fence inside. */
function mdBlock(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

function stepLine(step: TraceStep, locale: Locale): string {
  const t = TEXT[locale];
  const parts = [`**${t.kinds[step.kind]}** · ${mdInline(step.label)}`];
  if (step.file) parts.push(`(${mdInline(step.file)})`);
  let line = `- ${parts.join(" ")}`;
  if (step.detail) {
    const detail = step.detail.length > 1200 ? step.detail.slice(0, 1200) + "…" : step.detail;
    line += "\n" + detail.split("\n").map((row) => `  > ${row}`).join("\n");
  }
  return line;
}

export function reportToMarkdown(report: VerificationReport): string {
  const t = TEXT[report.locale];
  const out: string[] = [];
  out.push(`# ${t.title}`, "");
  out.push(`- **${t.project}:** ${mdInline(report.projectName)}`);
  out.push(`- **${t.date}:** ${report.dateText}`);
  out.push(`- **${t.language}:** ${t.languageName}`);
  out.push(`- ${t.by}`, "");

  out.push(`## 1. ${t.objective}`, "");
  if (report.briefGoal) out.push(`*${t.briefGoal}:* ${mdInline(report.briefGoal)}`, "");
  if (report.requests.length === 0) out.push(t.noRequests, "");
  report.requests.forEach((request, index) => {
    if (report.requests.length > 1) out.push(`**${t.requestN(index + 1)}**`, "");
    out.push(mdBlock(request), "");
  });

  out.push(`## 2. ${t.rules}`, "");
  out.push(report.rules ? mdBlock(report.rules) : t.noRules, "");

  out.push(`## 3. ${t.files}`, "");
  if (report.files.length === 0) out.push(t.noFiles);
  for (const file of report.files) {
    const hints = file.hints.length ? ` (${file.hints.join(", ")})` : "";
    out.push(`- ${mdInline(file.name)} — ${file.cited ? t.cited : t.notCited}${file.cited ? hints : ""}`);
  }
  if (report.missingReferences.length > 0) {
    out.push("", `**${t.missing}:** ${report.missingReferences.map(mdInline).join(", ")}`);
  }
  out.push("");

  out.push(`## 4. ${t.trace}`, "");
  out.push(t.traceIntro, "");
  out.push(report.hasReviewer ? `${t.reviewNote}: ${report.reviewCount}.` : t.noReview, "");
  for (const turn of report.turns) {
    out.push(`### ${t.turnN(turn.number)}`, "");
    if (turn.request) out.push(mdBlock(turn.request), "");
    if (turn.steps.length === 0) out.push(turn.answers.length ? t.noSteps : t.noAnswerYet, "");
    else out.push(...turn.steps.map((step) => stepLine(step, report.locale)), "");
    for (const answer of turn.answers) if (answer.unchecked) out.push(`*${t.unchecked}*`, "");
  }

  out.push(`## 5. ${t.result}`, "");
  const answers = report.turns.flatMap((turn) => turn.answers.map((answer) => ({ turn, answer })));
  if (answers.length === 0) out.push(t.noResult, "");
  answers.forEach(({ turn, answer }, index) => {
    if (answers.length > 1) out.push(`### ${t.answerN(index + 1)} (${t.turnN(turn.number)})`, "");
    out.push(answer.text, "");
    if (answer.cited.length > 0) {
      out.push(
        `**${t.sources}:** ${answer.cited
          .map((cited) => mdInline(cited.name) + (cited.hints.length ? ` (${cited.hints.join(", ")})` : ""))
          .join(", ")}`,
        "",
      );
    }
  });
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlPre(text: string): string {
  return `<pre class="block">${escapeHtml(text)}</pre>`;
}

/** Standalone black-and-white HTML dossier. `autoPrint` adds a script that opens the print dialog. */
export function reportToHtml(report: VerificationReport, options: { autoPrint?: boolean } = {}): string {
  const t = TEXT[report.locale];
  const lang = report.locale === "en" ? "en" : "es";
  const body: string[] = [];
  body.push(`<h1>${escapeHtml(t.title)}</h1>`);
  body.push(
    `<dl class="meta"><dt>${t.project}</dt><dd>${escapeHtml(report.projectName)}</dd><dt>${t.date}</dt><dd>${escapeHtml(
      report.dateText,
    )}</dd><dt>${t.language}</dt><dd>${t.languageName}</dd></dl>`,
  );
  body.push(`<p class="by">${t.by}</p>`);

  body.push(`<h2>1. ${t.objective}</h2>`);
  if (report.briefGoal) body.push(`<p><em>${t.briefGoal}:</em> ${escapeHtml(report.briefGoal)}</p>`);
  if (report.requests.length === 0) body.push(`<p class="muted">${t.noRequests}</p>`);
  report.requests.forEach((request, index) => {
    if (report.requests.length > 1) body.push(`<p><strong>${t.requestN(index + 1)}</strong></p>`);
    body.push(htmlPre(request));
  });

  body.push(`<h2>2. ${t.rules}</h2>`);
  body.push(report.rules ? htmlPre(report.rules) : `<p class="muted">${t.noRules}</p>`);

  body.push(`<h2>3. ${t.files}</h2>`);
  if (report.files.length === 0) body.push(`<p class="muted">${t.noFiles}</p>`);
  else {
    body.push("<ul>");
    for (const file of report.files) {
      const hints = file.cited && file.hints.length ? ` (${escapeHtml(file.hints.join(", "))})` : "";
      body.push(
        `<li><code>${escapeHtml(file.name)}</code> — <span class="${file.cited ? "cited" : "muted"}">${
          file.cited ? t.cited : t.notCited
        }</span>${hints}</li>`,
      );
    }
    body.push("</ul>");
  }
  if (report.missingReferences.length > 0) {
    body.push(`<p><strong>${t.missing}:</strong> ${report.missingReferences.map((ref) => `<code>${escapeHtml(ref)}</code>`).join(", ")}</p>`);
  }

  body.push(`<h2>4. ${t.trace}</h2>`);
  body.push(`<p class="muted">${t.traceIntro}</p>`);
  body.push(`<p>${report.hasReviewer ? `${t.reviewNote}: ${report.reviewCount}.` : t.noReview}</p>`);
  for (const turn of report.turns) {
    body.push(`<h3>${t.turnN(turn.number)}</h3>`);
    if (turn.request) body.push(htmlPre(turn.request));
    if (turn.steps.length === 0) body.push(`<p class="muted">${turn.answers.length ? t.noSteps : t.noAnswerYet}</p>`);
    else {
      body.push(`<ol class="steps">`);
      for (const step of turn.steps) {
        const detail = step.detail ? (step.detail.length > 1200 ? step.detail.slice(0, 1200) + "…" : step.detail) : "";
        body.push(
          `<li><span class="kind">${escapeHtml(t.kinds[step.kind])}</span> ${escapeHtml(step.label)}${
            step.file ? ` <code>${escapeHtml(step.file)}</code>` : ""
          }${detail ? `<div class="detail">${escapeHtml(detail)}</div>` : ""}</li>`,
        );
      }
      body.push("</ol>");
    }
    for (const answer of turn.answers) if (answer.unchecked) body.push(`<p><em>${t.unchecked}</em></p>`);
  }

  body.push(`<h2>5. ${t.result}</h2>`);
  const answers = report.turns.flatMap((turn) => turn.answers.map((answer) => ({ turn, answer })));
  if (answers.length === 0) body.push(`<p class="muted">${t.noResult}</p>`);
  answers.forEach(({ turn, answer }, index) => {
    if (answers.length > 1) body.push(`<h3>${t.answerN(index + 1)} (${t.turnN(turn.number)})</h3>`);
    body.push(htmlPre(answer.text));
    if (answer.cited.length > 0) {
      body.push(
        `<p><strong>${t.sources}:</strong> ${answer.cited
          .map((cited) => `<code>${escapeHtml(cited.name)}</code>${cited.hints.length ? ` (${escapeHtml(cited.hints.join(", "))})` : ""}`)
          .join(", ")}</p>`,
      );
    }
  });

  const script = options.autoPrint
    ? `<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},250)});</script>`
    : "";
  const printButton = options.autoPrint
    ? ""
    : `<p class="noprint"><button onclick="window.print()">${t.print}</button></p>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(t.title)} · ${escapeHtml(report.projectName)}</title>
<style>
  body { font-family: Georgia, "Times New Roman", serif; color: #111; background: #fff; max-width: 760px; margin: 32px auto; padding: 0 20px; line-height: 1.55; }
  h1, h2, h3, .kind, button, dt { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  h1 { font-size: 26px; margin: 0 0 12px; }
  h2 { font-size: 18px; border-bottom: 1px solid #111; padding-bottom: 4px; margin-top: 28px; }
  h3 { font-size: 15px; margin: 18px 0 6px; }
  dl.meta { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin: 0; }
  dt { font-weight: 600; }
  dd { margin: 0; }
  .by, .muted { color: #555; }
  .cited { font-weight: 600; }
  pre.block { white-space: pre-wrap; word-wrap: break-word; font: inherit; border-left: 3px solid #111; padding: 4px 12px; margin: 8px 0; background: #fafafa; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.92em; }
  ol.steps { padding-left: 22px; }
  ol.steps li { margin: 6px 0; }
  .kind { display: inline-block; border: 1px solid #111; border-radius: 999px; padding: 0 8px; font-size: 12px; margin-right: 4px; }
  .detail { white-space: pre-wrap; color: #333; border-left: 2px solid #bbb; padding-left: 10px; margin: 4px 0 4px 2px; font-size: 0.95em; }
  button { border: 1px solid #111; background: #111; color: #fff; border-radius: 999px; padding: 8px 16px; font-size: 14px; cursor: pointer; }
  @media print { body { margin: 0; max-width: none; } .noprint { display: none; } pre.block { background: #fff; } h2, h3 { break-after: avoid; } li, pre.block { break-inside: avoid; } }
</style>
</head>
<body>
${printButton}
${body.join("\n")}
${script}
</body>
</html>
`;
}

export function reportFileName(report: VerificationReport, extension: "md" | "html"): string {
  const stamp = new Date(report.generatedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())}`;
  const prefix = report.locale === "en" ? "verification-report" : "informe-verificacion";
  return `${prefix}-${projectSlug(report.projectName)}-${day}.${extension}`;
}

/** Short plain summary for «Copiar resumen». */
export function reportSummaryText(report: VerificationReport): string {
  const t = TEXT[report.locale];
  const lines = [
    `${t.title} · ${report.projectName}`,
    `${t.date}: ${report.dateText}`,
    `${t.objective}: ${report.requests[0] ?? "—"}`,
    `${t.rules}: ${report.rules ? report.rules.split("\n").length : 0}`,
    `${t.sources}: ${report.citedFiles.length ? report.citedFiles.map((cited) => cited.name).join(", ") : "—"}`,
    `${t.trace}: ${report.stepCount}`,
  ];
  return lines.join("\n");
}

