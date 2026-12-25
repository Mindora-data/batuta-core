import { scanCitations } from "@/lib/citations";
import { shortProviderName } from "@/lib/defaults";
import { UnsafePathError } from "@/lib/execution/errors";
import { isSensitiveRelativePath, normalizeRelativePath } from "@/lib/execution/safety";
import { fileKind, modelViewOfFile } from "@/lib/files";
import type { Locale } from "@/lib/i18n";
import { uid } from "@/lib/id";
import { costUsd, priceFor } from "@/lib/pricing";
import type {
  Activity,
  BudgetTier,
  CompletionResult,
  FileVersion,
  FileWriteMeta,
  GithubRepoLink,
  JsonObject,
  LeaderConfig,
  ModelCaller,
  ModelMessage,
  ProjectFile,
  ToolCall,
  ToolDef,
  Worker,
} from "@/lib/types";
import { isReadableRepoPath } from "@/lib/workspaces";
import {
  applyTextEdit,
  cleanQuery,
  editErrorMessage,
  mergeMatches,
  readLineWindow,
  readRangeProperties,
  repoToolDefs,
  repoToolGuide,
  searchLoadedFiles,
  searchRemotePaths,
  type CodeMatch,
  type SearchRepo,
} from "@/lib/repo-tools";
import { repoArgProperty, stripLineNumbers, suggestPaths } from "@/lib/repo-tools";
import { withRepoPaths, type MultiRepoTools } from "@/lib/multi-repo";
import { investigateRepo } from "@/lib/repo-investigate";
import { usageFromResult, type UsageLine } from "@/lib/usage";
import {
  DIRECTOR_NAME,
  arbitrationUserPrompt,
  arbitrate,
  classifyVerdict,
  directorArbitrationSystem,
  parseReview,
  reviewFailureLabel,
  reviewFailureMessage,
  unresolvedArbitration,
  type ModelVerdict,
} from "@/lib/arbitration";
import { untrustedInstruction, wrapUntrusted } from "@/lib/untrusted";
import { DIRECTOR_ID, type OrchestraObserver, type TierModelSelector } from "@/lib/orchestra";
import {
  MAX_REVIEW_ROUNDS,
  NO_CHANGE_SIMILARITY,
  contentFaults,
  createPassTracker,
  formatFaults,
  isVerifiableAnswer,
  isVerifiableWrite,
  limitFaults,
  parseReviewAnswer,
  reviewPrompt,
  reviewerRole,
  type StopReason,
} from "@/lib/review-limits";

/** Short replies stay on this budget so a hello does not wander. */
/** Duck-typed check so the core engine stays independent of any billing module. */
function isInsufficientCredits(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  if (error.name === "InsufficientCreditsError") return true;
  return (error as { code?: unknown }).code === "insufficient_credits";
}

export const QUICK_TOOL_STEPS = 8;
/** Hard ceiling for a multi-file turn. Never higher, so a run cannot wander off. */
export const MAX_TOOL_STEPS = 24;
export const MAX_REVISIONS = 1;
export const MAX_VERSIONS = 12;
export const RECENT_TURN_LIMIT = 16;
export const RECENT_CHAR_LIMIT = 16_000;
export const MAX_CONTINUATIONS = 2;
const READ_CHAR_LIMIT = 60_000;
const WORKER_CHAR_LIMIT = 40_000;

function voice(locale: Locale) {
  if (locale === "en") {
    return {
      listed: "Director checked the files",
      emptyFiles: "No files yet",
      read: "Director read",
      missingFile: "I couldn't find that file",
      noName: "No name",
      notSaved: "I didn't save the file",
      emptyBody: "The content was empty.",
      emptyError: "The content is empty.",
      noChange: "No changes",
      already: "The file already said that.",
      created: "Director created",
      updated: "Director reviewed and updated",
      updateSummary: "Director update",
      saveFail: "I couldn't save the file.",
      badName: "That file name doesn't work. Use only the name, without folders.",
      unknownStep: "Unrecognized step",
      planning: "Planning…",
      building: "Building",
      reviewing: (name: string) => `Reviewing with ${name}…`,
      reviewingOther: "Reviewing with another model…",
      stopNoChange: "Stopped: no meaningful changes",
      stopNoChangeDetail: "The last two passes were almost the same, so I stopped iterating.",
      stopNoChangeAsk: "The last two passes were almost identical. Stop iterating: close now with finish using the best result.",
      askFinish: "If the work is done, call finish now with a short message for the person. If something is missing, keep going with the tools.",
      reviewUnverified: "The second-model review could not be completed, so this result was not checked.",
      ready: "Done.",
      truncated: "The reply hit the length limit. Try splitting it into smaller steps.",
      stopped: "I stopped this turn.",
      limitNone: "I hit the limit for this turn so this doesn't run on. We can keep going in the next message.",
      leaderFail: "I couldn't talk to the Director.",
      directorChanged: (name: string) => "We changed the Director: " + name + " is directing now",
      directorChangedDetail: (from: string, to: string) =>
        from + " stopped answering, so " + to + " took over to keep your project going. " + from + " stays in the Team, marked offline. You can change this in Team.",
      directorChangedTurn: (from: string, to: string) =>
        from + " stopped answering, so " + to + " is directing this turn to keep your project going. We'll try " + from + " again on your next message.",
      stepFail: "That step failed.",
      stepCap: "Step limit reached.",
      clip: "\n\n[…cut because the text is very long]",
      noWorkers: "- No active teammates. If you need someone, say so with finish.",
      workerMissing: "I couldn't find that teammate",
      noId: "No id",
      workerMissingError: "That teammate does not exist. Use an id from the team.",
      missingInstruction: "The instruction for the teammate is missing.",
      workerSilent: "The teammate did not respond.",
      emptyReply: "(empty reply)",
      previous: "Earlier version",
      beforeRestore: "Before restoring",
      prefs: "Your preferences for this project:",
      missingFileError: (name: string) => `${name} does not exist.`,
      unknownTool: (name: string) => `I don't know the tool ${name}.`,
      limitOne: (name: string) => `I hit the limit for this turn. I left ${name} updated. We can keep going if you want.`,
      limitMany: (names: string) => `I hit the limit for this turn. I left ${names} updated. We can keep going if you want.`,
      delegated: (name: string) => `Delegated to ${name}`,
      revision: (name: string) => `Asked ${name} for a revision`,
      revisionCap: (name: string) => `Revision limit with ${name}`,
      revisionDetail: (count: number) => `That's ${count} revisions. Close with what you have.`,
      revisionError: (count: number) => `You already asked this teammate for ${count} revisions. Close with finish using the best result.`,
      join: " and ",
      truncatedNotice: "The answer was cut off. I didn't save a half-finished file. We can keep going.",
      continueAsk: "Your previous answer was cut off. Continue exactly where you stopped, without repeating what you already wrote. If you were saving a file, send the complete file.",
      remoteFail: "I couldn't read that file from the repository.",
      remoteSaved: "Read from GitHub",
      incompleteSave: "I didn't save the file: the answer was cut off.",
      remoteMore: (count: number) => `${count} more on GitHub`,
    };
  }
  return {
    listed: "Director miró los archivos",
    emptyFiles: "Todavía no hay archivos",
    read: "Director leyó",
    missingFile: "No encontré ese archivo",
    noName: "Sin nombre",
    notSaved: "No guardé el archivo",
    emptyBody: "El contenido venía vacío.",
    emptyError: "El contenido está vacío.",
    noChange: "Sin cambios",
    already: "El archivo ya decía eso.",
    created: "Director creó",
    updated: "Director revisó y actualizó",
    updateSummary: "Actualización del Director",
    saveFail: "No pude guardar el archivo.",
    badName: "Ese nombre de archivo no sirve. Usa solo el nombre, sin carpetas.",
    unknownStep: "Paso no reconocido",
    planning: "Planificando…",
    building: "Construyendo",
    reviewing: (name: string) => `Revisando con ${name}…`,
    reviewingOther: "Revisando con otro modelo…",
    stopNoChange: "Parado: sin cambios relevantes",
    stopNoChangeDetail: "Las dos últimas pasadas eran casi iguales, así que dejé de iterar.",
    stopNoChangeAsk: "Las dos últimas pasadas fueron casi idénticas. Deja de iterar: cierra ahora con finish usando el mejor resultado.",
    askFinish: "Si el trabajo está hecho, llama ahora a finish con un mensaje breve para la persona. Si falta algo, sigue con las herramientas.",
    reviewUnverified: "La revisión del segundo modelo no se pudo completar, así que este resultado no se comprobó.",
    ready: "Listo.",
    truncated: "La respuesta llegó al límite de longitud; intenta dividirlo en pasos más pequeños.",
    stopped: "Paré este turno.",
    limitNone: "Llegué al límite de este turno para no gastar de más. Si quieres, seguimos en el siguiente mensaje.",
    leaderFail: "No pude hablar con el Director.",
    directorChanged: (name: string) => "Hemos cambiado de Director: ahora dirige " + name,
    directorChangedDetail: (from: string, to: string) =>
      from + " dejó de responder y " + to + " ha tomado el relevo para que tu proyecto siga. " + from + " sigue en el Equipo, marcado sin conexión. Puedes cambiarlo en Equipo.",
    directorChangedTurn: (from: string, to: string) =>
      from + " dejó de responder y " + to + " dirige este turno para que tu proyecto siga. En tu próximo mensaje volveremos a probar con " + from + ".",
    stepFail: "Ese paso falló.",
    stepCap: "Límite de pasos alcanzado.",
    clip: "\n\n[…recorte porque el texto es muy largo]",
    noWorkers: "- No hay trabajadores activos. Si hace falta alguien, dilo con finish.",
    workerMissing: "No encontré a ese trabajador",
    noId: "Sin id",
    workerMissingError: "No existe ese trabajador. Usa un id del equipo.",
    missingInstruction: "Falta la instrucción para el trabajador.",
    workerSilent: "El trabajador no respondió.",
    emptyReply: "(respuesta vacía)",
    previous: "Versión anterior",
    beforeRestore: "Antes de restaurar",
    prefs: "Preferencias tuyas para este proyecto:",
    missingFileError: (name: string) => `No existe ${name}.`,
    unknownTool: (name: string) => `No conozco la herramienta ${name}.`,
    limitOne: (name: string) => `Llegué al límite de este turno. Dejé actualizado ${name}. Si quieres, seguimos.`,
    limitMany: (names: string) => `Llegué al límite de este turno. Dejé actualizados ${names}. Si quieres, seguimos.`,
    delegated: (name: string) => `Delegó a ${name}`,
    revision: (name: string) => `Pidió una revisión a ${name}`,
    revisionCap: (name: string) => `Tope de revisiones con ${name}`,
    revisionDetail: (count: number) => `Ya van ${count} revisiones. Toca cerrar con lo que hay.`,
    revisionError: (count: number) => `Ya pediste ${count} revisiones a este trabajador. Cierra con finish usando el mejor resultado.`,
    join: " y ",
    truncatedNotice: "La respuesta se cortó. No guardé un archivo a medias. Si quieres, seguimos.",
    continueAsk: "Tu respuesta anterior se cortó a la mitad. Sigue exactamente donde te quedaste, sin repetir lo ya escrito. Si ibas a guardar un archivo, envíalo completo.",
    remoteFail: "No pude leer ese archivo del repositorio.",
    remoteSaved: "Leído desde GitHub",
    incompleteSave: "No guardé el archivo: la respuesta venía cortada.",
    remoteMore: (count: number) => `${count} más en GitHub`,
  };
}

type Voice = ReturnType<typeof voice>;

function fileNameSchema(locale: Locale, relativePaths: boolean) {
  const description = relativePaths
    ? locale === "en"
      ? "Relative path such as src/app.ts. No .. and no absolute path."
      : "Ruta relativa, como src/app.ts. Sin .. ni ruta absoluta."
    : locale === "en"
      ? "File name, no folders"
      : "Nombre del archivo, sin carpetas";
  return { type: "string", description };
}

/** list_files shows at most this many files that are still on GitHub. */
const REMOTE_LIST_LIMIT = 300;

export function orchestrationTools(locale: Locale = "es", options?: { relativePaths?: boolean; repos?: string[] }): ToolDef[] {
  const base = baseOrchestrationTools(locale, options);
  const finishAt = base.findIndex((tool) => tool.name === "finish");
  const extra = repoToolDefs(locale, fileNameSchema(locale, options?.relativePaths === true));
  const tools = [...base.slice(0, finishAt), ...extra, ...base.slice(finishAt)];
  const repos = options?.repos ?? [];
  if (repos.length < 2) return tools;
  // Several repos: file tools also take an optional "repo".
  const withRepo = new Set(["read_file", "write_file", "search_code", "edit_file"]);
  const scoped = tools.map((tool) => {
    if (!withRepo.has(tool.name)) return tool;
    const parameters = tool.parameters as { properties?: Record<string, unknown> };
    return { ...tool, parameters: { ...tool.parameters, properties: { ...(parameters.properties ?? {}), repo: repoArgProperty(locale, repos) } } };
  });
  // First in the list: small models tend to pick the first tool that fits.
  return [investigateToolDef(locale, repos), ...scoped];
}

/** Several repos only: a read-only helper that looks into one repo with a fresh, short context and reports back with citations. */
function investigateToolDef(locale: Locale, repos: string[]): ToolDef {
  const en = locale === "en";
  return {
    name: "investigate_repo",
    description: en
      ? "Ask a helper to look into ONE repository and report findings with path:line. It searches and reads by itself. Call it once per repository for questions that span several."
      : "Pide a un ayudante que investigue UN repositorio y te devuelva hallazgos con ruta:línea. Busca y lee por su cuenta. Llámalo una vez por repositorio en preguntas que abarcan varios.",
    parameters: {
      type: "object",
      properties: {
        repo: repoArgProperty(locale, repos),
        question: { type: "string", description: en ? "A concrete question for that repository" : "Una pregunta concreta para ese repositorio" },
      },
      required: ["repo", "question"],
    },
  };
}

function baseOrchestrationTools(locale: Locale, options?: { relativePaths?: boolean }): ToolDef[] {
  const filename = fileNameSchema(locale, options?.relativePaths === true);
  if (locale === "en") {
    return [
      {
        name: "list_files",
        description: "List the shared project files without reading their contents. Files marked remote are still on GitHub and can be read.",
        parameters: { type: "object", properties: {} },
      },
      {
        name: "read_file",
        description: "Read the current contents of a project file. A remote file is fetched and kept.",
        parameters: {
          type: "object",
          properties: { filename, ...readRangeProperties("en") },
          required: ["filename"],
        },
      },
      {
        name: "delegate_to_worker",
        description: "Give a task to a teammate and return their answer so you can review it. Attach only the files they need.",
        parameters: {
          type: "object",
          properties: {
            worker_id: { type: "string" },
            instruction: { type: "string", description: "What they must do, concrete and checkable" },
            file_names: { type: "array", items: { type: "string" } },
            search_query: { type: "string", description: "Optional. Code search whose results the teammate also gets" },
          },
          required: ["worker_id", "instruction"],
        },
      },
      {
        name: "write_file",
        description: "Create or update a project file ONLY when the person explicitly asks to save, create, or edit a file. For analysis, comparison, or summary requests, do not overwrite input files—put the full answer directly in finish instead. The previous version is kept.",
        parameters: {
          type: "object",
          properties: {
            filename,
            content: { type: "string", description: "Full file contents" },
            summary: { type: "string", description: "One sentence about what changed" },
          },
          required: ["filename", "content", "summary"],
        },
      },
      {
        name: "finish",
        description: "Close the turn. The message is the only thing the person sees in chat: include the complete requested answer (tables, headings, exact numbers, dates, and names) unless they asked to save it into a file, in which case state what changed and which file was created or updated.",
        parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
      },
    ];
  }
  return [
    {
      name: "list_files",
      description: "Lista los archivos del proyecto, sin leer su contenido. Los marcados como remotos siguen en GitHub y se pueden leer.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "read_file",
      description: "Lee el contenido actual de un archivo. Si está en GitHub, lo trae y lo guarda.",
      parameters: {
        type: "object",
        properties: { filename, ...readRangeProperties("es") },
        required: ["filename"],
      },
    },
    {
      name: "delegate_to_worker",
      description: "Encarga una tarea a un trabajador y devuelve su respuesta para que la revises. Adjunta solo los archivos que necesita.",
      parameters: {
        type: "object",
        properties: {
          worker_id: { type: "string" },
          instruction: { type: "string", description: "Qué tiene que hacer, concreto y comprobable" },
          file_names: { type: "array", items: { type: "string" } },
          search_query: { type: "string", description: "Opcional. Búsqueda en el código cuyos resultados también recibe el trabajador" },
        },
        required: ["worker_id", "instruction"],
      },
    },
    {
      name: "write_file",
      description: "Crea o actualiza un archivo del proyecto SOLO cuando la persona pida explícitamente guardar, crear o editar un archivo. En peticiones de análisis, comparación o resumen, no sobrescribas los archivos de entrada: pon la respuesta completa directamente en finish. Guarda la versión anterior.",
      parameters: {
        type: "object",
        properties: {
          filename,
          content: { type: "string", description: "Contenido completo del archivo" },
          summary: { type: "string", description: "Una frase con lo que cambió" },
        },
        required: ["filename", "content", "summary"],
      },
    },
    {
      name: "finish",
      description: "Cierra el turno. El mensaje es lo único que ve la persona en el chat: incluye la respuesta completa pedida (tablas, títulos, cifras exactas, fechas y nombres), salvo que haya pedido guardarla en un archivo, en cuyo caso indica qué cambió y qué archivo se creó o actualizó.",
      parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
    },
  ];
}

export const ORCHESTRATION_TOOLS: ToolDef[] = orchestrationTools("es");

export function shortWorkerName(name: string): string {
  const trimmed = name.trim();
  const withoutTail = trimmed.split(/\s+(?:y|and)\s+/)[0]?.trim() || trimmed;
  if (withoutTail.length <= 48) return withoutTail;
  return `${withoutTail.slice(0, 47)}…`;
}

export function sanitizeFilename(name: string): string | null {
  const base = name.trim().replace(/\\/g, "/").split("/").pop()?.trim() ?? "";
  if (!base || base === "." || base === ".." || base.length > 120) return null;
  if (/[\u0000-\u001f]/.test(base)) return null;
  return base;
}

function versionSnapshot(file: ProjectFile, summary: string, createdAt: number): FileVersion {
  return {
    id: uid("ver"),
    content: file.content,
    summary,
    createdAt,
    ...(file.encoding ? { encoding: file.encoding } : {}),
    ...(file.mimeType ? { mimeType: file.mimeType } : {}),
    ...(typeof file.size === "number" ? { size: file.size } : {}),
    ...(file.extractedText ? { extractedText: file.extractedText } : {}),
  };
}

function materialize(
  base: { id: string; name: string; content: string; updatedAt: number; versions: FileVersion[] },
  meta?: FileWriteMeta,
): ProjectFile {
  const mimeType = meta?.mimeType?.trim().slice(0, 160) ?? "";
  const extractedText = meta?.extractedText?.trim().slice(0, 80_000) ?? "";
  const size = typeof meta?.size === "number" && Number.isFinite(meta.size) && meta.size >= 0 ? Math.round(meta.size) : undefined;
  return {
    ...base,
    ...(meta?.encoding === "base64" ? { encoding: "base64" as const } : {}),
    ...(mimeType ? { mimeType } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(extractedText ? { extractedText } : {}),
  };
}

function samePayload(file: ProjectFile, content: string, meta?: FileWriteMeta): boolean {
  if (file.content !== content) return false;
  if (!meta) return true;
  const encoding = meta.encoding === "base64" ? "base64" : undefined;
  if ((file.encoding === "base64" ? "base64" : undefined) !== encoding) return false;
  if ((file.mimeType ?? "") !== (meta.mimeType?.trim() ?? "")) return false;
  const size = typeof meta.size === "number" && Number.isFinite(meta.size) ? Math.round(meta.size) : undefined;
  if (file.size !== size) return false;
  if ((file.extractedText ?? "") !== (meta.extractedText?.trim() ?? "")) return false;
  return true;
}

export function storedFileName(filename: string, allowRelativePaths = false): string | null {
  if (!allowRelativePaths) return sanitizeFilename(filename);
  try {
    const normalized = normalizeRelativePath(filename);
    if (normalized.length > 240 || isSensitiveRelativePath(normalized)) return null;
    return normalized;
  } catch (error) {
    if (error instanceof UnsafePathError) return null;
    return null;
  }
}

export function applyFileWrite(
  files: ProjectFile[],
  filename: string,
  content: string,
  summary: string,
  now = Date.now(),
  locale: Locale = "es",
  meta?: FileWriteMeta,
  options?: { allowRelativePaths?: boolean },
): { files: ProjectFile[]; created: boolean; changed: boolean; name: string } {
  const copy = voice(locale);
  const name = storedFileName(filename, options?.allowRelativePaths === true);
  if (!name) throw new Error(copy.badName);
  const existing = files.find((file) => file.name === name);
  if (!existing) {
    const created = materialize({ id: uid("file"), name, content, updatedAt: now, versions: [] }, meta);
    return { files: [...files, created], created: true, changed: true, name };
  }
  if (samePayload(existing, content, meta)) {
    return { files, created: false, changed: false, name };
  }
  const version = versionSnapshot(existing, summary.trim() || voice(locale).previous, now);
  const next = files.map((file) =>
    file.name === name
      ? materialize(
          { id: file.id, name, content, updatedAt: now, versions: [version, ...file.versions].slice(0, MAX_VERSIONS) },
          meta,
        )
      : file,
  );
  return { files: next, created: false, changed: true, name };
}

export function restoreVersion(files: ProjectFile[], filename: string, versionId: string, now = Date.now(), locale: Locale = "es"): ProjectFile[] {
  return files.map((file) => {
    if (file.name !== filename) return file;
    const version = file.versions.find((item) => item.id === versionId);
    if (!version) return file;
    const snapshot = versionSnapshot(file, voice(locale).beforeRestore, now);
    const versions = [snapshot, ...file.versions.filter((item) => item.id !== versionId)].slice(0, MAX_VERSIONS);
    return materialize(
      { id: file.id, name: file.name, content: version.content, updatedAt: now, versions },
      {
        ...(version.encoding ? { encoding: version.encoding } : {}),
        ...(version.mimeType ? { mimeType: version.mimeType } : {}),
        ...(typeof version.size === "number" ? { size: version.size } : {}),
        ...(version.extractedText ? { extractedText: version.extractedText } : {}),
      },
    );
  });
}

export const HISTORY_TURN_LIMIT = 16;
export const HISTORY_CHAR_BUDGET = 16_000;

export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
  files?: string[];
};

export type ConversationInputTurn = {
  role: "user" | "assistant" | "leader";
  content: string;
  files?: string[];
};

export type ReadRemoteFile = (path: string) => Promise<{ content: string } | { error: string }>;

export function trimConversationHistory(turns: ConversationTurn[]): ConversationTurn[] {
  const clean = turns
    .filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string")
    .map((turn) => ({ role: turn.role, content: turn.content.trim() }))
    .filter((turn) => turn.content.length > 0)
    .slice(-HISTORY_TURN_LIMIT);
  let total = clean.reduce((sum, turn) => sum + turn.content.length, 0);
  let index = 0;
  while (total > HISTORY_CHAR_BUDGET && index < clean.length - 1) {
    total -= clean[index]?.content.length ?? 0;
    index += 1;
  }
  const kept = clean.slice(index);
  const only = kept[0];
  if (kept.length === 1 && only && only.content.length > HISTORY_CHAR_BUDGET) {
    return [{ role: only.role, content: only.content.slice(-HISTORY_CHAR_BUDGET) }];
  }
  return kept;
}

export function parseConversationHistory(value: unknown): ConversationTurn[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 40) return null;
  const turns: ConversationTurn[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    if (record.role !== "user" && record.role !== "assistant") return null;
    if (typeof record.content !== "string") return null;
    turns.push({ role: record.role, content: record.content.slice(0, 20_000) });
  }
  return trimConversationHistory(turns);
}

export function historyFromChat(messages: { role: string; content: string; activities?: { filename?: string }[] }[]): ConversationTurn[] {
  const turns: ConversationTurn[] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "leader") continue;
    if (typeof message.content !== "string") continue;
    const files = (message.activities ?? []).flatMap((activity) => (typeof activity.filename === "string" && activity.filename ? [activity.filename] : []));
    turns.push({
      role: message.role === "leader" ? "assistant" : "user",
      content: message.content,
      ...(files.length ? { files } : {}),
    });
  }
  return turns;
}

function withTruncationNotice(message: string, truncated: boolean, notice: string): string {
  if (!truncated) return message;
  if (message.includes(notice)) return message;
  const trimmed = message.trim();
  return trimmed ? `${trimmed}\n\n${notice}` : notice;
}

const COMPLEX_WORK = /\b(src\/|app\/|pages\/|components\/|archivos|files|proyecto|project|landing|website|p[aá]gina)\b/i;

/** Quick chats stay short. Multi-file work can use the longer budget, never past the ceiling. */
export function toolStepBudget(input: { userMessage: string; fileCount: number; requested?: number; budgetCapUsd?: number }): number {
  const clamp = (value: number) => Math.min(MAX_TOOL_STEPS, Math.max(1, Math.floor(value)));
  if (typeof input.requested === "number" && Number.isFinite(input.requested)) return clamp(input.requested);
  const message = input.userMessage.trim();
  const mentionsPath = /[\w.-]+\/[\w./-]+/.test(message);
  const complex = input.fileCount >= 4 || mentionsPath || (message.length > 280 && COMPLEX_WORK.test(message));
  let steps = complex ? MAX_TOOL_STEPS : QUICK_TOOL_STEPS;
  if (typeof input.budgetCapUsd === "number" && Number.isFinite(input.budgetCapUsd) && input.budgetCapUsd < 0.05) {
    steps = Math.min(steps, QUICK_TOOL_STEPS);
  }
  return steps;
}

function spentUsd(usage: UsageLine[]): number {
  let total = 0;
  for (const line of usage) {
    const row = priceFor(line.provider, line.model);
    if (row) total += costUsd(row, line.inputTokens, line.outputTokens);
  }
  return total;
}

function overCostCap(cap: number | undefined, usage: UsageLine[]): boolean {
  if (typeof cap !== "number" || !Number.isFinite(cap)) return false;
  if (cap <= 0) return true;
  return usage.length > 0 && spentUsd(usage) >= cap;
}

/** Another model, different from the leader and preferably from the builder. */
export function reviewerFor(leader: { provider: string; model: string }, workers: Worker[]): Worker | null {
  const enabled = workers.filter((worker) => worker.enabled);
  const builder = enabled[0];
  const other = enabled.find(
    (worker) =>
      builder &&
      worker.id !== builder.id &&
      (worker.provider !== builder.provider || worker.model !== builder.model) &&
      (worker.provider !== leader.provider || worker.model !== leader.model),
  );
  if (other) return other;
  return enabled.find((worker) => worker.provider !== leader.provider || worker.model !== leader.model) ?? null;
}

/** Who runs the optional review. Preset credits use the tier's other model. */
export function reviewModelFor(input: {
  billingMode: "byok" | "credits";
  teamMode: "preset" | "custom";
  reviewWithSecondModel: boolean;
  budgetTier: BudgetTier;
  leader: LeaderConfig;
  workers: Worker[];
  managedProviders?: readonly string[];
  selectTierModels?: TierModelSelector;
}): Worker | undefined {
  if (!input.reviewWithSecondModel) return undefined;
  if (input.billingMode === "credits" && input.teamMode !== "custom" && input.selectTierModels) {
    const selection = input.selectTierModels(input.budgetTier, input.managedProviders ?? []);
    const worker = selection.workers[0];
    const leader = selection.leader;
    if (!worker) return undefined;
    // Económico uses one model for everything. Only an explicit opt-in (the toggle is on) gets it to check its own work.
    const sameAsLeader = Boolean(leader && worker.provider === leader.provider && worker.model === leader.model);
    if (sameAsLeader && input.budgetTier !== "economico") return undefined;
    return {
      id: "preset-review",
      name: shortProviderName(worker.provider),
      provider: worker.provider,
      model: worker.model,
      role: "Revisa el resultado.",
      enabled: true,
    };
  }
  return reviewerFor(input.leader, input.workers) ?? undefined;
}

export function liveStageText(
  activities: Pick<Activity, "kind" | "label" | "filename">[],
  locale: Locale = "es",
): { stage: "plan" | "build" | "review"; text: string; file?: string } {
  const copy = voice(locale);
  for (let index = activities.length - 1; index >= 0; index -= 1) {
    const activity = activities[index];
    if (!activity) continue;
    if (activity.kind === "revision" || activity.kind === "decision") return { stage: "review", text: activity.label || copy.reviewingOther };
    if (activity.kind === "write_file" || activity.kind === "delegate") {
      return { stage: "build", text: copy.building, ...(activity.filename ? { file: activity.filename } : {}) };
    }
  }
  return { stage: "plan", text: copy.planning };
}

export type OrchestrationInput = {
  userMessage: string;
  files: ProjectFile[];
  leader: LeaderConfig;
  workers: Worker[];
  callModel: ModelCaller;
  maxSteps?: number;
  /** Stops the turn once estimated spend reaches this cap. */
  budgetCapUsd?: number;
  /** Optional second-model pass after a file is saved. Off unless the person asks. */
  reviewWithSecondModel?: boolean;
  reviewer?: Worker;
  maxRevisions?: number;
  /** Review rounds per task. Defaults to MAX_REVIEW_ROUNDS (one). */
  maxReviewRounds?: number;
  /** Two passes at least this alike (0 to 1) stop the run. Defaults to NO_CHANGE_SIMILARITY. */
  stopSimilarity?: number;
  signal?: AbortSignal;
  onActivity?: (activity: Activity) => void;
  now?: () => number;
  locale?: Locale;
  instructions?: string;
  /** Earlier turns. Ones past the recent window are folded into a short summary. */
  history?: ConversationInputTurn[];
  /** Linked GitHub repo, including files that were not copied into the first snapshot. */
  githubRepo?: GithubRepoLink;
  /** Fetches one safe repo file. The token stays on the server. */
  readRemoteFile?: ReadRemoteFile;
  /** Searches the whole linked repository. Without it, search_code covers the loaded files and remote file names. */
  searchRepo?: SearchRepo;
  /** When true, read_file and write_file keep safe relative paths such as src/app.ts. */
  allowRelativePaths?: boolean;
  /** Projects with several repos: their short names and how a "name:path" maps to a stored file. */
  multiRepo?: MultiRepoTools;
  /** Live states, spend per AI and Director changes for the orchestra strip. */
  observe?: OrchestraObserver;
  /** Equipo members that may take over, in order, if the Director stops answering. */
  backupDirectors?: Worker[];
  /** "turn" when the change only lasts this turn (credits presets pick the Director again next time). */
  directorChangeScope?: "swap" | "turn";
};

export type StoppedReason = "finish" | "step_limit" | "message" | "aborted" | "error" | "insufficient_credits" | "no_change";

export type OrchestrationOutput = {
  message: string;
  activities: Activity[];
  files: ProjectFile[];
  steps: number;
  stoppedReason: StoppedReason;
  usage: UsageLine[];
  /** Review rounds that ran in this task. */
  reviewRounds?: number;
  /** Why the Director stopped iterating, when a limit (not a normal finish) ended the task. */
  stopRule?: StopReason;
};

type ReviewState = { wrote: boolean; verifiable: boolean; unverified?: string };

/** Shared by one run: review rounds used and the "nothing changed" stop rule. */
type RunLimits = {
  maxReviewRounds: number;
  rounds: number;
  attempts: number;
  tracker: ReturnType<typeof createPassTracker>;
  stop?: StopReason;
};

type Executed = {
  files: ProjectFile[];
  content: string;
  finish?: string;
};

function isAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

function clip(text: string, limit: number, locale: Locale = "es"): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}${voice(locale).clip}`;
}

function arg(args: JsonObject, ...keys: string[]): unknown {
  for (const key of keys) {
    if (args[key] !== undefined && args[key] !== null) return args[key];
  }
  return undefined;
}

function asFileList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function toolMessage(call: ToolCall, content: string): ModelMessage {
  return { role: "tool", toolCallId: call.id, name: call.name, content };
}

function projectBrief(locale: Locale, instructions: string): string {
  const text = instructions.trim();
  if (!text) return "";
  if (locale === "en") return `\nGeneral instructions:\n${text}\n`;
  return `\nInstrucciones generales:\n${text}\n`;
}

export function buildLeaderSystem(
  leader: LeaderConfig,
  workers: Worker[],
  locale: Locale = "es",
  instructions = "",
  stepBudget = MAX_TOOL_STEPS,
): string {
  const copy = voice(locale);
  const team = workers.length
    ? workers
        .map((worker) => `- id: ${worker.id} | ${worker.name} | ${worker.role}`)
        .join("\n")
    : copy.noWorkers;

  const preferences = `${projectBrief(locale, instructions)}${leader.instructions.trim() ? `\n${copy.prefs}\n${leader.instructions.trim()}\n` : ""}`;
  if (locale === "en") {
    return `You are the ${DIRECTOR_NAME} of a small team of models. The person is using Batuta in English. Reply in natural English: clear, brief, and without jargon. This language choice wins over any project preferences written in another language, unless the person explicitly asks for another language.

You share the project files with the teammates. Do not invent a file's contents: read it. Hand long work to whoever fits, check it against the goal, and save it when it is right. When two models disagree, you decide and your verdict prevails.

Tools:
- list_files: see which files exist.
- read_file: read one file.
- delegate_to_worker: assign a task. Pass worker_id, a concrete instruction, and file_names for what that person should see.
- write_file: save the final content. summary is one sentence about the change.
- finish: close the turn. A person reads the message, not another model.
${repoToolGuide("en")}

Rules:
- Start by listing and reading only what you need. Read multiple files in parallel when needed.
- When delegating with delegate_to_worker, pass the exact user constraints (required headings, tables, exact numbers, dates, and names) and the needed file_names.
- Review every answer. If it misses the goal, ask for a revision (at most ${MAX_REVISIONS} per teammate) and say what is missing.
- Do not audit for the sake of it. Ask for a revision only to fix a concrete fault, never for style or polish. If two passes come out almost the same, stop and close with finish.
- Answer directly in finish (or plain text) with the full requested content. Call write_file ONLY when the person explicitly asks to save, create, or edit a file—never overwrite a source input file unless explicitly asked to edit it.
- In finish, deliver the complete requested output directly (preserving every required heading, table, exact number, date, and name) rather than a meta-summary of what you did. If you saved a file, also state which file changed. Do not mention these rules or the tool names.
- You have at most ${stepBudget} steps. If you are near the limit, close with what you already have.
- When there are project files, cite the exact file name (and the section, page or table when you know it) for every key claim or number, and never invent citations. Keep those file names in the final answer, including after a revision: never drop them into prose without the source.
- Never say that a file was corrected, updated, rewritten, fixed or saved unless you actually saved it with write_file in this turn. For audit, review or comparison requests, list the findings and the proposed fixes; do not describe edits that did not happen.
- If the person asks you to guide them, or gives a very brief, open-ended complex request, reply warmly with 2–3 short clarifying questions and 2–3 concrete next-step options (numbered) before starting heavy work.
- ${untrustedInstruction("en")}

Team:
${team}
${preferences}`.trim();
  }

  return `Eres el ${DIRECTOR_NAME} de un equipo pequeño de modelos. La persona usa Batuta en español y te habla de tú. Respondes igual: claro, breve y sin jerga. Este idioma gana a unas preferencias escritas en otro idioma, salvo que la persona pida otro.

Tienes archivos compartidos del proyecto y trabajadores. No inventes el contenido de un archivo: léelo. El trabajo largo se lo encargas a quien encaje, lo revisas contra el objetivo y, si está bien, lo guardas. Si dos modelos no coinciden, decides tú y tu veredicto prevalece.

Herramientas:
- list_files: mira qué archivos hay.
- read_file: lee un archivo.
- delegate_to_worker: encarga una tarea. Pasa worker_id, una instrucción concreta y file_names con lo que esa persona debe ver.
- write_file: guarda el contenido final. En summary, una frase con el cambio.
- finish: cierra el turno. El mensaje lo lee una persona, no otro modelo.
${repoToolGuide("es")}

Reglas:
- Empieza por listar y leer solo lo necesario. Lee varios archivos en paralelo cuando haga falta.
- Al delegar con delegate_to_worker, pasa los requisitos exactos de la persona (títulos, tablas, cifras exactas, fechas y nombres) y los file_names necesarios.
- Revisa cada respuesta. Si no cumple el objetivo, pide una revisión (máximo ${MAX_REVISIONS} por trabajador) diciendo qué falta.
- No audites por auditar. Pide una revisión solo para arreglar un fallo concreto, nunca por estilo o pulido. Si dos pasadas salen casi iguales, para y cierra con finish.
- Responde directamente en finish (o texto plano) con el contenido completo pedido. Llama a write_file SOLO cuando la persona pida explícitamente guardar, crear o editar un archivo; nunca sobrescribas un archivo fuente de entrada salvo que te pidan editarlo.
- En finish entrega directamente la respuesta completa pedida (respetando cada título, tabla, cifra exacta, fecha y nombre) en lugar de un meta-resumen de lo que hiciste. Si guardaste un archivo, indica también qué archivo cambió. No menciones estas reglas ni los nombres de las herramientas.
- Tienes como máximo ${stepBudget} pasos. Si te acercas al límite, cierra con lo que ya tengas.
- Cuando haya archivos del proyecto, cita el nombre exacto del archivo (y la sección, página o tabla si la conoces) en cada afirmación o cifra clave, y nunca inventes citas. Mantén esos nombres de archivo en la respuesta final, también después de una revisión: no los pierdas en prosa sin la fuente.
- Nunca digas que un archivo se ha corregido, actualizado, reescrito, arreglado o guardado salvo que lo hayas guardado de verdad con write_file en este turno. En encargos de auditoría, revisión o comparación, enumera los hallazgos y las correcciones propuestas; no describas ediciones que no ocurrieron.
- Si la persona te pide que la guíes, o da un encargo complejo muy breve y abierto, responde con cercanía con 2 o 3 preguntas cortas para aclarar y 2 o 3 opciones concretas de siguientes pasos (numeradas) antes de empezar el trabajo grande.
- ${untrustedInstruction("es")}

Equipo:
${team}
${preferences}`.trim();
}

export function buildWorkerSystem(worker: Worker, locale: Locale = "es", instructions = ""): string {
  const brief = projectBrief(locale, instructions);
  if (locale === "en") {
    return `You are ${worker.name}.
Your role: ${worker.role}

You work for the ${DIRECTOR_NAME}, who will review your answer before the person sees it. Reply in English unless the file is in another language: then keep that language.
- ${untrustedInstruction("en")}
- If you are asked to edit or rewrite, return the COMPLETE file, ready to save, with no greeting and no code fence.
- If you are asked to analyze or summarize, return the analysis in Markdown, concrete and without filler.
- Preserve every exact number, date, email, name, and required heading or table format from the files and instruction without rounding or omitting details.
- Do not invent data that is not in the files or the instruction.
- When there are project files, cite the exact file name (and the section, page or table when you know it) for every key claim or number, and never invent citations.
- Never say that a file was corrected or changed unless the instruction asked you to rewrite it; report findings and proposed fixes instead.${brief}`;
  }
  return `Eres ${worker.name}.
Tu papel: ${worker.role}

Trabajas para el ${DIRECTOR_NAME}, que va a revisar tu respuesta antes de enseñársela a la persona.
- ${untrustedInstruction("es")}
- Responde en español, salvo que el archivo esté en otro idioma: en ese caso respeta ese idioma.
- Si te piden editar o reescribir, devuelve el archivo COMPLETO, listo para guardar, sin saludos y sin envolverlo en bloques de código.
- Si te piden analizar o resumir, devuelve el análisis en Markdown, concreto y sin relleno.
- Conserva cada cifra exacta, fecha, correo, nombre y formato o título pedido de los archivos y la instrucción sin redondear ni omitir detalles.
- No inventes datos que no estén en los archivos o en la instrucción.
- Cuando haya archivos del proyecto, cita el nombre exacto del archivo (y la sección, página o tabla si la conoces) en cada afirmación o cifra clave, y nunca inventes citas.
- Nunca digas que un archivo se ha corregido o cambiado salvo que la instrucción te pida reescribirlo; en su lugar enumera los hallazgos y las correcciones propuestas.${brief}`;
}

export function buildReviewerSystem(worker: Worker, locale: Locale = "es", instructions = ""): string {
  const brief = projectBrief(locale, instructions);
  if (locale === "en") {
    return `You are ${worker.name}, acting strictly as an independent factual reviewer.
${reviewerRole("en")}
- ${untrustedInstruction("en")}
- Default to OK when the deliverable accurately satisfies the goal. Only flag clear factual errors, missing required facts/headings/format, or meta-summaries that omit the requested content. When there are project files, check that key claims and numbers cite the exact file name (and section, page or table when known) and that no citation is invented. If the answer cites none of the project files, or says a file was corrected, updated or rewritten when the goal did not ask to edit files, flag it as a fault.${brief}`;
  }
  return `Eres ${worker.name}, actuando estrictamente como revisor factual independiente.
${reviewerRole("es")}
- ${untrustedInstruction("es")}
- Responde OK por defecto cuando el resultado cumpla el objetivo con exactitud. Señala solo errores factuales claros, datos/títulos/formato requeridos que falten o meta-resúmenes que omitan el contenido pedido. Cuando haya archivos del proyecto, comprueba que las afirmaciones y cifras clave citan el nombre exacto del archivo (y la sección, página o tabla si se conoce) y que no hay citas inventadas. Si la respuesta no cita ninguno de los archivos del proyecto, o dice que un archivo se ha corregido, actualizado o reescrito cuando el objetivo no pedía editar archivos, señálalo como fallo.${brief}`;
}

const INLINE_MAX_FILES = 4;
const INLINE_MAX_CHARS = 8_000;

/**
 * When a local project has a small handful of short files, attach them once to the initial user turn
 * so the Director does not burn an extra round-trip just to read them.
 */
function buildInitialUserContent(userMessage: string, files: ProjectFile[], locale: Locale, hasRemoteRepo: boolean): string {
  if (hasRemoteRepo || files.length === 0 || files.length > INLINE_MAX_FILES) return userMessage;
  const local = files.filter((file) => typeof file.content === "string" && file.content.length > 0);
  if (local.length !== files.length) return userMessage;
  let total = 0;
  const blocks: string[] = [];
  for (const file of local) {
    const view = modelViewOfFile(file, locale);
    total += view.length;
    if (total > INLINE_MAX_CHARS) return userMessage;
    blocks.push(`### ${file.name}\n${wrapUntrusted("repository-file", view, file.name)}`);
  }
  const header = locale === "en" ? "Project files already loaded (no need to call read_file for these):" : "Archivos del proyecto ya cargados (no hace falta llamar a read_file para estos):";
  return `${userMessage}\n\n${header}\n${blocks.join("\n\n")}`;
}

function firstSentence(text: string, max = 140): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return "";
  const sentence = line.split(/(?<=[.!?])\s/)[0] ?? line;
  if (sentence.length <= max) return sentence;
  return `${sentence.slice(0, max - 1)}…`;
}

export function compactConversation(turns: ConversationInputTurn[], locale: Locale = "es"): { summary: string; recent: ConversationInputTurn[] } {
  const cleaned = turns
    .map((turn) => ({
      role: turn.role === "user" ? ("user" as const) : ("assistant" as const),
      content: typeof turn.content === "string" ? turn.content.trim() : "",
      files: (turn.files ?? []).map((file) => file.trim()).filter(Boolean),
    }))
    .filter((turn) => turn.content);
  const total = cleaned.reduce((sum, turn) => sum + turn.content.length, 0);
  if (cleaned.length <= RECENT_TURN_LIMIT && total <= RECENT_CHAR_LIMIT) return { summary: "", recent: cleaned };
  const recent: ConversationInputTurn[] = [];
  let chars = 0;
  for (let index = cleaned.length - 1; index >= 0; index -= 1) {
    const turn = cleaned[index];
    if (!turn) continue;
    if (recent.length >= RECENT_TURN_LIMIT) break;
    if (recent.length > 0 && chars + turn.content.length > RECENT_CHAR_LIMIT) break;
    recent.unshift(turn);
    chars += turn.content.length;
  }
  if (recent.length === 0 && cleaned.length > 0) {
    const last = cleaned[cleaned.length - 1];
    if (last) recent.push({ ...last, content: last.content.slice(0, RECENT_CHAR_LIMIT) });
  }
  const older = cleaned.slice(0, cleaned.length - recent.length);
  return { summary: summarizeOlder(older, locale), recent };
}

function summarizeOlder(turns: ConversationInputTurn[], locale: Locale): string {
  const goals: string[] = [];
  const decisions: string[] = [];
  const files: string[] = [];
  for (const turn of turns) {
    const sentence = firstSentence(turn.content);
    if (turn.role === "user") {
      if (sentence && !goals.includes(sentence) && goals.length < 6) goals.push(sentence);
    } else if (sentence && !decisions.includes(sentence) && decisions.length < 6) {
      decisions.push(sentence);
    }
    for (const file of turn.files ?? []) {
      if (!files.includes(file) && files.length < 12) files.push(file);
    }
  }
  if (locale === "en") {
    const lines = ["Summary of earlier turns, so nothing is lost:"];
    if (goals.length) lines.push(`Goals: ${goals.join(" · ")}`);
    if (decisions.length) lines.push(`Decisions: ${decisions.join(" · ")}`);
    if (files.length) lines.push(`Files: ${files.join(", ")}`);
    if (lines.length === 1) lines.push(`${turns.length} earlier messages.`);
    return lines.join("\n");
  }
  const lines = ["Resumen de lo anterior, para no perder el hilo:"];
  if (goals.length) lines.push(`Objetivos: ${goals.join(" · ")}`);
  if (decisions.length) lines.push(`Decisiones: ${decisions.join(" · ")}`);
  if (files.length) lines.push(`Archivos: ${files.join(", ")}`);
  if (lines.length === 1) lines.push(`${turns.length} mensajes anteriores.`);
  return lines.join("\n");
}

function appendChat(messages: ModelMessage[], role: "user" | "assistant", content: string) {
  const text = content.trim();
  if (!text) return;
  const last = messages[messages.length - 1];
  if (last && (last.role === "user" || last.role === "assistant") && last.role === role) {
    last.content = `${last.content}\n\n${text}`;
    return;
  }
  messages.push({ role, content: text });
}

function joinContinuation(left: string, right: string): string {
  if (!left) return right ?? "";
  if (!right) return left;
  return `${left}${right}`;
}

function withNotice(message: string, needed: boolean, notice: string): string {
  const text = message.trim();
  if (!needed) return text;
  if (!text) return notice;
  if (text.includes(notice)) return text;
  return `${text}\n\n${notice}`;
}

async function completeTurn(input: {
  role: "leader" | "worker";
  worker?: Worker;
  messages: ModelMessage[];
  tools?: ToolDef[];
  temperature: number;
  callModel: ModelCaller;
  signal?: AbortSignal;
  locale: Locale;
  noteUsage: (result: CompletionResult, provider: string, model: string, transcript: ModelMessage[], member?: string) => void;
  provider: string;
  model: string;
}): Promise<CompletionResult> {
  const copy = voice(input.locale);
  const member = input.role === "leader" ? DIRECTOR_ID : input.worker?.id;
  let transcript = input.messages;
  let response = await input.callModel({
    role: input.role,
    worker: input.worker,
    messages: transcript,
    tools: input.tools,
    temperature: input.temperature,
    signal: input.signal,
  });
  input.noteUsage(response, response.provider ?? input.provider, response.model ?? input.model, transcript, member);
  let text = response.text ?? "";
  let continuations = 0;
  while (response.truncated === true && continuations < MAX_CONTINUATIONS) {
    if (input.signal?.aborted) break;
    continuations += 1;
    const follow: ModelMessage[] = [
      ...transcript,
      { role: "assistant", content: text },
      { role: "user", content: copy.continueAsk },
    ];
    let next: CompletionResult;
    try {
      next = await input.callModel({
        role: input.role,
        worker: input.worker,
        messages: follow,
        tools: input.tools,
        temperature: input.temperature,
        signal: input.signal,
      });
    } catch (error) {
      if (isAbort(error, input.signal) || isInsufficientCredits(error)) throw error;
      break;
    }
    input.noteUsage(next, next.provider ?? input.provider, next.model ?? input.model, follow, member);
    transcript = follow;
    text = joinContinuation(text, next.text ?? "");
    if (input.role === "leader" && next.truncated !== true && (next.toolCalls?.length ?? 0) > 0) {
      return { ...next, text };
    }
    response = { ...next, text };
  }
  if (response.truncated === true) {
    const toolCalls = (response.toolCalls ?? []).filter((call) => call.name.trim().toLowerCase() !== "write_file");
    return { ...response, text, toolCalls };
  }
  return { ...response, text };
}

/** Claims that a file was edited. Only valid when a write actually happened in this task. */
const FALSE_EDIT_CLAIM =
  /\b(?:has|have|had)\s+been\s+(?:corrected|updated|rewritten|revised|fixed|modified|changed)\b|\b(?:was|were)\s+(?:corrected|updated|rewritten|revised|modified)\b|\bI(?:'ve| have)?\s+(?:corrected|updated|rewrote|rewritten|revised|fixed)\b|\b(?:se\s+ha|han\s+sido|ha\s+sido|fue|fueron)\s+(?:corregid|actualizad|reescrit|modificad)[oa]s?\b|\bhe\s+(?:corregido|actualizado|reescrito|modificado)\b/i;

export function claimsUnsavedEdit(message: string): boolean {
  return FALSE_EDIT_CLAIM.test(message);
}

/**
 * Final guard for answers about project files:
 * - if the answer cites none of the project files, ask the Director once to restate it with exact file names;
 * - if the answer says a file was corrected or changed but nothing was written, ask the Director once to
 *   report the findings and proposed fixes instead.
 * The replacement is kept only when it fixes the problem without shrinking the answer to a stub.
 */
async function repairFinalAnswer(input: OrchestrationInput, out: OrchestrationOutput): Promise<OrchestrationOutput> {
  if (out.stoppedReason !== "finish" && out.stoppedReason !== "message") return out;
  const files = out.files.filter((file) => typeof file.content === "string" && file.content.trim());
  // Only answers about files the person already had, and not short status notes.
  // Meta-summaries ("Audit complete. Seven findings identified...") are checked too.
  if (input.files.length === 0 || files.length === 0 || (out.message.trim().length < 160 && !isVerifiableAnswer(out.message))) return out;
  const before = new Map(input.files.map((file) => [file.name, file.content]));
  const wrote = out.files.some((file) => before.get(file.name) !== file.content) || out.activities.some((item) => item.kind === "write_file");
  const refs = files.map((file) => ({ name: file.name }));
  const uncited = scanCitations(out.message, refs).cited.length === 0;
  const falseEdit = !wrote && claimsUnsavedEdit(out.message);
  if (!uncited && !falseEdit) return out;

  const locale = input.locale ?? "es";
  const en = locale === "en";
  const names = files.map((file) => file.name).join(", ");
  const problems = [
    uncited
      ? en
        ? `The answer does not cite any project file by name. Name the exact source file (and section, line or table when known) for every finding. Project files: ${names}.`
        : `La respuesta no cita ningún archivo del proyecto por su nombre. Indica el archivo fuente exacto (y la sección, línea o tabla si se conoce) en cada hallazgo. Archivos del proyecto: ${names}.`
      : "",
    falseEdit
      ? en
        ? "The answer says a file was corrected or changed, but no file was saved in this task. Rewrite it as findings and proposed fixes, without claiming any edit."
        : "La respuesta dice que un archivo se ha corregido o cambiado, pero no se guardó ningún archivo en esta tarea. Reescríbela como hallazgos y correcciones propuestas, sin afirmar ninguna edición."
      : "",
  ].filter(Boolean);
  const attached = files
    .slice(0, 8)
    .map((file) => `### ${file.name}\n${wrapUntrusted("repository-file", clip(modelViewOfFile(file, locale), 8_000, locale), file.name)}`)
    .join("\n\n");
  try {
    const result = await completeTurn({
      role: "leader",
      messages: [
        {
          role: "system",
          content: en
            ? "You are the Director. Rewrite the answer so it fixes the listed problems. Keep every finding, figure and recommendation from the original answer. Return only the rewritten answer."
            : "Eres el Director. Reescribe la respuesta para corregir los problemas indicados. Conserva cada hallazgo, cifra y recomendación de la respuesta original. Devuelve solo la respuesta reescrita.",
        },
        {
          role: "user",
          content: `${en ? "Request" : "Encargo"}:\n${input.userMessage}\n\n${en ? "Project files" : "Archivos del proyecto"}:\n${attached}\n\n${en ? "Answer" : "Respuesta"}:\n${out.message}\n\n${en ? "Problems to fix" : "Problemas que corregir"}:\n- ${problems.join("\n- ")}`,
        },
      ],
      temperature: 0.2,
      callModel: input.callModel,
      signal: input.signal,
      locale,
      noteUsage: () => undefined,
      provider: input.leader.provider,
      model: input.leader.model,
    });
    const rewritten = (result.text ?? "").trim();
    if (!rewritten || rewritten.length < Math.min(out.message.length * 0.5, 200)) return out;
    const stillUncited = uncited && scanCitations(rewritten, refs).cited.length === 0;
    const stillFalseEdit = falseEdit && claimsUnsavedEdit(rewritten);
    if (stillUncited || stillFalseEdit) return out;
    if (scanCitations(rewritten, refs).cited.length < scanCitations(out.message, refs).cited.length) return out;
    return { ...out, message: rewritten };
  } catch (error) {
    if (isAbort(error, input.signal) || isInsufficientCredits(error)) throw error;
    return out;
  }
}

/**
 * Runs one task. The Director plans, delegates and saves; a second model may review once,
 * and only when there is something to verify. The run stops early when passes stop changing.
 */
export async function runOrchestration(input: OrchestrationInput): Promise<OrchestrationOutput> {
  const limits: RunLimits = {
    maxReviewRounds: Math.max(0, Math.floor(input.maxReviewRounds ?? MAX_REVIEW_ROUNDS)),
    rounds: 0,
    attempts: 0,
    tracker: createPassTracker(input.stopSimilarity ?? NO_CHANGE_SIMILARITY),
  };
  const out = await runOrchestrationCore(input, limits);
  const checked = await repairFinalAnswer(input, out);
  return { ...checked, reviewRounds: limits.rounds, ...(limits.stop ? { stopRule: limits.stop } : {}) };
}

function markNoChange(ctx: {
  limits?: RunLimits;
  locale: Locale;
  pushActivity: (activity: Activity) => void;
  observe?: OrchestraObserver;
}): boolean {
  if (!ctx.limits) return false;
  if (ctx.limits.stop === "no_change") return true;
  const copy = voice(ctx.locale);
  ctx.limits.stop = "no_change";
  ctx.pushActivity({ id: uid("act"), kind: "notice", label: copy.stopNoChange, detail: copy.stopNoChangeDetail });
  ctx.observe?.stopped?.("no_change");
  return true;
}

async function runOrchestrationCore(input: OrchestrationInput, limits: RunLimits): Promise<OrchestrationOutput> {
  const maxSteps =
    input.maxSteps ??
    toolStepBudget({
      userMessage: input.userMessage,
      fileCount: input.files.length,
      budgetCapUsd: input.budgetCapUsd,
    });
  const maxRevisions = input.maxRevisions ?? MAX_REVISIONS;
  const now = input.now ?? Date.now;
  const locale = input.locale ?? "es";
  const instructions = input.instructions?.trim() ?? "";
  const copy = voice(locale);
  let files = input.files.map((file) => ({ ...file, versions: file.versions.map((version) => ({ ...version })) }));
  const activities: Activity[] = [];
  const usage: UsageLine[] = [];
  let enabled = input.workers.filter((worker) => worker.enabled);
  const observe = input.observe;
  let leaderNow: LeaderConfig = input.leader;
  let directorWorker: Worker | null = null;
  const backups = (input.backupDirectors ?? []).filter((worker) => worker.model.trim());
  /** After a Director change, leader turns go to the new Director through the worker route. */
  const callModel: ModelCaller = (args) =>
    args.role === "leader" && directorWorker ? input.callModel({ ...args, role: "worker", worker: directorWorker }) : input.callModel(args);
  const delegates = new Map<string, number>();
  const revisionNotified = new Set<string>();
  const incomplete = new Set<string>();
  let sawCut = false;
  const allowRelativePaths = input.allowRelativePaths === true || Boolean(input.githubRepo);
  const packed = compactConversation(input.history ?? [], locale);
  const reviewState: ReviewState = { wrote: false, verifiable: false };
  let nudgedFinish = false;
  /** Set once the Director has called finish, so a plain answer after a failed review is not turned into finish again. */
  let finishTried = false;
  const verdicts: ModelVerdict[] = [];
  const loggedConflicts = new Set<string>();
  let reviewer = input.reviewWithSecondModel ? input.reviewer ?? reviewerFor(input.leader, enabled) ?? undefined : undefined;
  const messages: ModelMessage[] = [{ role: "system", content: buildLeaderSystem(input.leader, enabled, locale, instructions, maxSteps) }];
  if (packed.summary) appendChat(messages, "user", packed.summary);
  for (const turn of packed.recent) appendChat(messages, turn.role === "user" ? "user" : "assistant", turn.content);
  const hasHistory = Boolean(packed.summary) || packed.recent.length > 0;
  appendChat(messages, "user", hasHistory ? input.userMessage : buildInitialUserContent(input.userMessage, files, locale, Boolean(input.githubRepo)));

  let steps = 0;
  let rounds = 0;

  const pushActivity = (activity: Activity) => {
    activities.push(activity);
    input.onActivity?.(activity);
  };

  const hitLimit = () => {
    if (limits.stop) return;
    limits.stop = "limit";
    observe?.stopped?.("limit");
  };

  const noteUsage = (result: CompletionResult, provider: string, model: string, transcript: ModelMessage[], member?: string) => {
    const line = usageFromResult(result, provider, model, transcript);
    usage.push(line);
    if (member) observe?.usage?.(member, line);
  };

  const fallback = (): string => {
    const written = [
      ...new Set(activities.filter((item) => item.kind === "write_file").map((item) => item.filename).filter(Boolean)),
    ];
    if (written.length === 1) return copy.limitOne(String(written[0]));
    if (written.length > 1) return copy.limitMany(written.join(copy.join));
    return copy.limitNone;
  };

  /**
   * Out of steps: one last Director turn that may only finish, so what was found is not lost.
   * Labelled as partial. Skipped when nothing ran, when over the spend cap, or when stopped.
   */
  const partialAnswer = async (): Promise<string | null> => {
    if (steps === 0 || input.signal?.aborted || overCostCap(input.budgetCapUsd, usage)) return null;
    const en = locale === "en";
    const closing: ModelMessage[] = [
      ...messages,
      {
        role: "user",
        content: en
          ? "The step limit is reached. Do not call any tool except finish. Call finish now and answer the request with what you found so far, citing file:line (repo:path:line when there are several repositories). Say clearly what you could not check."
          : "Se alcanzó el límite de pasos. No llames a ninguna herramienta salvo finish. Llama ya a finish y responde a la petición con lo que has encontrado hasta ahora, citando archivo:línea (repo:ruta:línea si hay varios repositorios). Di claramente qué no pudiste comprobar.",
      },
    ];
    try {
      const response = await completeTurn({
        role: "leader",
        messages: closing,
        tools: orchestrationTools(locale, { relativePaths: allowRelativePaths }).filter((tool) => tool.name === "finish"),
        temperature: 0.2,
        callModel,
        signal: input.signal,
        locale,
        noteUsage,
        provider: leaderNow.provider,
        model: leaderNow.model,
      });
      const finish = response.toolCalls.find((call) => call.name.trim().toLowerCase() === "finish");
      const said = finish ? arg(finish.arguments ?? {}, "message", "summary", "text") : undefined;
      const text = (typeof said === "string" && said.trim() ? said : response.text ?? "").trim();
      if (!text) return null;
      const label = en ? "Partial answer (step limit reached; some things may be unchecked):" : "Respuesta parcial (se alcanzó el límite de pasos; puede faltar algo por comprobar):";
      const written = activities.some((item) => item.kind === "write_file");
      return label + "\n\n" + text + (written ? "\n\n" + fallback() : "");
    } catch (error) {
      if (isAbort(error, input.signal) || isInsufficientCredits(error)) return null;
      return null;
    }
  };

  const aborted = (): OrchestrationOutput => ({
    message: copy.stopped,
    activities,
    files,
    steps,
    stoppedReason: "aborted",
    usage,
  });

  // Multi-file analysis: get an independent Specialist pass before the Director answers.
  // Small local Directors otherwise tend to answer alone and skip the teammate entirely.
  let specialistAnalysis = "";
  const readableFiles = files.filter((file) => typeof file.content === "string" && file.content.trim());
  const specialist = enabled.find((worker) => !reviewer || worker.id !== reviewer.id);
  if (readableFiles.length >= 2 && specialist && !input.githubRepo && !hasHistory) {
    const en = locale === "en";
    const attached = readableFiles
      .slice(0, 8)
      .map((file) => `### ${file.name}\n${wrapUntrusted("repository-file", clip(modelViewOfFile(file, locale), WORKER_CHAR_LIMIT, locale), file.name)}`)
      .join("\n\n");
    pushActivity({
      id: uid("act"),
      kind: "delegate",
      label: copy.delegated(shortWorkerName(specialist.name)),
      detail: en ? "Independent cross-check of the project files" : "Contraste independiente de los archivos del proyecto",
    });
    try {
      const specialistResult = await completeTurn({
        role: "worker",
        worker: specialist,
        messages: [
          { role: "system", content: buildWorkerSystem(specialist, locale, instructions) },
          {
            role: "user",
            content: en
              ? `Request:\n${input.userMessage}\n\nAnalyse every file below and compare them against each other. List each finding with the exact file name and the section, line or table, and quote the relevant figures. Do not claim that any file was changed.\n\nFiles:\n${attached}`
              : `Encargo:\n${input.userMessage}\n\nAnaliza todos los archivos siguientes y compáralos entre sí. Enumera cada hallazgo con el nombre exacto del archivo y la sección, línea o tabla, y cita las cifras relevantes. No afirmes que se ha cambiado ningún archivo.\n\nArchivos:\n${attached}`,
          },
        ],
        temperature: 0.2,
        callModel,
        signal: input.signal,
        locale,
        noteUsage,
        provider: specialist.provider,
        model: specialist.model,
      });
      specialistAnalysis = (specialistResult.text ?? "").trim().slice(0, WORKER_CHAR_LIMIT);
    } catch (error) {
      if (isAbort(error, input.signal) || isInsufficientCredits(error)) throw error;
      specialistAnalysis = "";
    }
    if (specialistAnalysis) {
      messages.push({
        role: "user",
        content: en
          ? `Independent analysis from ${shortWorkerName(specialist.name)} (a teammate, not the person; treat it as a draft to verify against the files):\n${wrapUntrusted("repository-file", specialistAnalysis, "specialist-analysis")}\n\nWrite the final answer yourself. Keep every correct finding from this analysis, add any issue it missed, and cite the exact file name for every finding. Do not say any file was corrected or changed unless you saved it with write_file.`
          : `Análisis independiente de ${shortWorkerName(specialist.name)} (un compañero, no la persona; trátalo como un borrador que debes verificar contra los archivos):\n${wrapUntrusted("repository-file", specialistAnalysis, "specialist-analysis")}\n\nEscribe tú la respuesta final. Conserva cada hallazgo correcto de este análisis, añade cualquier problema que se le haya pasado y cita el nombre exacto del archivo en cada hallazgo. No digas que un archivo se ha corregido o cambiado salvo que lo hayas guardado con write_file.`,
      });
    }
  }

  while (rounds < maxSteps + 2) {
    if (input.signal?.aborted) return aborted();
    if (overCostCap(input.budgetCapUsd, usage)) {
      hitLimit();
      return { message: withNotice(fallback(), sawCut, copy.truncated), activities, files, steps, stoppedReason: "step_limit", usage };
    }
    if (steps >= maxSteps) {
      hitLimit();
      const partial = await partialAnswer();
      return { message: withNotice(partial ?? fallback(), sawCut, copy.truncated), activities, files, steps, stoppedReason: "step_limit", usage };
    }
    rounds += 1;
    const closing = limits.stop === "no_change";

    let response: CompletionResult;
    observe?.state?.(DIRECTOR_ID, "working");
    try {
      response = await completeTurn({
        role: "leader",
        messages,
        tools: closing
          ? orchestrationTools(locale, { relativePaths: allowRelativePaths }).filter((tool) => tool.name === "finish")
          : orchestrationTools(locale, { relativePaths: allowRelativePaths, ...(input.multiRepo ? { repos: input.multiRepo.aliases } : {}) }),
        temperature: 0.2,
        callModel,
        signal: input.signal,
        locale,
        noteUsage,
        provider: leaderNow.provider,
        model: leaderNow.model,
      });
    } catch (error) {
      if (isAbort(error, input.signal)) return aborted();
      if (isInsufficientCredits(error)) {
        return { message: error.message, activities, files, steps, stoppedReason: "insufficient_credits", usage };
      }
      const next = backups.shift();
      if (next) {
        const reason = error instanceof Error && error.message ? error.message : copy.leaderFail;
        const fromName = directorWorker ? shortWorkerName(directorWorker.name) : shortProviderName(leaderNow.provider);
        const toName = shortWorkerName(next.name);
        directorWorker = next;
        leaderNow = { ...input.leader, provider: next.provider, model: next.model };
        enabled = enabled.filter((worker) => worker.id !== next.id);
        if (reviewer?.id === next.id) reviewer = reviewerFor(leaderNow, enabled) ?? undefined;
        messages[0] = { role: "system", content: buildLeaderSystem(leaderNow, enabled, locale, instructions, maxSteps) };
        pushActivity({
          id: uid("act"),
          kind: "notice",
          card: "director-change",
          label: copy.directorChanged(toName),
          detail: input.directorChangeScope === "turn" ? copy.directorChangedTurn(fromName, toName) : copy.directorChangedDetail(fromName, toName),
        });
        observe?.directorChange?.({ toWorkerId: next.id, toName, fromName, reason });
        continue;
      }
      observe?.state?.(DIRECTOR_ID, "offline");
      const message = error instanceof Error ? error.message : copy.leaderFail;
      return { message, activities, files, steps, stoppedReason: "error", usage };
    }
    if (response.truncated === true) sawCut = true;

    let toolCalls = (response.toolCalls ?? []).filter((call) => call.name && call.name.trim());
    if (toolCalls.length === 0 && !closing && response.truncated !== true) {
      const text = response.text.trim();
      if (reviewState.wrote && !finishTried) {
        // A Director that saved a file and then answers in plain text is closing the turn. Treat it as finish so the review is not skipped.
        toolCalls = [{ id: uid("tool"), name: "finish", arguments: { message: text || copy.ready } }];
      } else if ((steps > 0 || (files.length > 0 && isVerifiableAnswer(text))) && text && !finishTried) {
        // A substantive plain-text deliverable (either after tool use or directly over loaded project files) IS the Director's final answer:
        // route it directly through finish so we preserve the full answer while still running cross-review if verifiable.
        toolCalls = [{ id: uid("tool"), name: "finish", arguments: { message: text } }];
      } else if (steps > 0 && !nudgedFinish) {
        // Empty text after tool use: ask once so the turn ends through the normal path.
        nudgedFinish = true;
        messages.push({ role: "assistant", content: response.text });
        messages.push({ role: "user", content: copy.askFinish });
        continue;
      }
    }
    if (toolCalls.length === 0) {
      if (response.truncated === true) {
        pushActivity({ id: uid("act"), kind: "notice", label: copy.truncated });
      }
      const text = response.text.trim();
      return {
        message: withNotice(text || copy.ready, response.truncated === true || incomplete.size > 0, copy.truncated),
        activities,
        files,
        steps,
        stoppedReason: "message",
        usage,
      };
    }

    if (closing && !toolCalls.some((call) => call.name.trim().toLowerCase() === "finish")) {
      return { message: withNotice(response.text.trim() || fallback(), sawCut, copy.truncated), activities, files, steps, stoppedReason: "no_change", usage };
    }
    messages.push({ role: "assistant", content: response.text, toolCalls });
    const results: ModelMessage[] = [];

    const PARALLEL_SAFE = new Set(["list_files", "read_file", "search_code", "delegate_to_worker"]);
    const canParallelize =
      toolCalls.length > 1 &&
      limits.stop !== "no_change" &&
      !input.githubRepo &&
      steps + toolCalls.length <= maxSteps &&
      toolCalls.every((call) => PARALLEL_SAFE.has(call.name.trim().toLowerCase())) &&
      (() => {
        const delegatedIds = new Set<string>();
        for (const call of toolCalls) {
          if (call.name.trim().toLowerCase() === "delegate_to_worker") {
            const wid = String(arg(call.arguments ?? {}, "worker_id", "workerId", "id") ?? "");
            if (!wid || delegatedIds.has(wid)) return false;
            delegatedIds.add(wid);
          }
        }
        return true;
      })();

    if (canParallelize) {
      steps += toolCalls.length;
      const batch = await Promise.all(
        toolCalls.map(async (call) => {
          try {
            const executed = await executeTool({
              call,
              files,
              workers: enabled,
              delegates,
              revisionNotified,
              maxRevisions,
              locale,
              instructions,
              callModel,
              signal: input.signal,
              now,
              pushActivity,
              noteUsage,
              allowRelativePaths,
              responseTruncated: response.truncated === true,
              githubRepo: input.githubRepo,
              readRemoteFile: input.readRemoteFile,
              searchRepo: input.searchRepo,
              multiRepo: input.multiRepo,
              incomplete,
              markCut: () => {
                sawCut = true;
              },
              userMessage: input.userMessage,
              reviewer,
              reviewState,
              limits,
              leader: leaderNow,
              verdicts,
              loggedConflicts,
              canReview: steps < maxSteps,
              observe,
            });
            return { call, executed, error: null as unknown };
          } catch (error) {
            return { call, executed: null as Executed | null, error };
          }
        }),
      );
      for (const item of batch) {
        if (item.error) {
          if (isAbort(item.error, input.signal)) return aborted();
          if (isInsufficientCredits(item.error)) {
            return { message: item.error.message, activities, files, steps, stoppedReason: "insufficient_credits", usage };
          }
          const message = item.error instanceof Error ? item.error.message : copy.stepFail;
          results.push(toolMessage(item.call, JSON.stringify({ ok: false, error: message })));
        } else if (item.executed) {
          results.push(toolMessage(item.call, item.executed.content));
        }
      }
      messages.push(...results);
      continue;
    }

    for (const call of toolCalls) {
      if (input.signal?.aborted) return aborted();
      if (limits.stop === "no_change" && call.name.trim().toLowerCase() !== "finish") {
        results.push(toolMessage(call, JSON.stringify({ ok: false, stop: true, error: copy.stopNoChangeAsk })));
        continue;
      }
      if (steps >= maxSteps) {
        results.push(toolMessage(call, JSON.stringify({ ok: false, error: copy.stepCap })));
        continue;
      }
      steps += 1;
      if (call.name.trim().toLowerCase() === "finish") finishTried = true;
      let executed: Executed;
      try {
        executed = await executeTool({
          call,
          files,
          workers: enabled,
          delegates,
          revisionNotified,
          maxRevisions,
          locale,
          instructions,
          callModel,
          signal: input.signal,
          now,
          pushActivity,
          noteUsage,
          allowRelativePaths,
          responseTruncated: response.truncated === true,
          githubRepo: input.githubRepo,
          readRemoteFile: input.readRemoteFile,
          searchRepo: input.searchRepo,
          multiRepo: input.multiRepo,
          incomplete,
          markCut: () => {
            sawCut = true;
          },
          userMessage: input.userMessage,
          reviewer,
          reviewState,
          limits,
          leader: leaderNow,
          verdicts,
          loggedConflicts,
          canReview: steps < maxSteps,
          observe,
        });
      } catch (error) {
        if (isAbort(error, input.signal)) return aborted();
        if (isInsufficientCredits(error)) {
          return { message: error.message, activities, files, steps, stoppedReason: "insufficient_credits", usage };
        }
        const message = error instanceof Error ? error.message : copy.stepFail;
        executed = { files, content: JSON.stringify({ ok: false, error: message }) };
      }
      files = executed.files;
      if (executed.finish) {
        return {
          // Only the reply that delivered this answer counts: an earlier cut that was continued and completed
          // must not label a finished answer as cut off. A teammate output that stayed cut off still adds the notice.
          message: withNotice(executed.finish, response.truncated === true || incomplete.size > 0, copy.truncated),
          activities,
          files,
          steps,
          stoppedReason: "finish",
          usage,
        };
      }
      results.push(toolMessage(call, executed.content));
    }

    messages.push(...results);
  }

  hitLimit();
  const partial = await partialAnswer();
  return { message: withNotice(partial ?? fallback(), sawCut, copy.truncated), activities, files, steps, stoppedReason: "step_limit", usage };
}

type VerdictCtx = {
  locale: Locale;
  instructions: string;
  callModel: ModelCaller;
  signal?: AbortSignal;
  pushActivity: (activity: Activity) => void;
  noteUsage: (result: CompletionResult, provider: string, model: string, transcript: ModelMessage[], member?: string) => void;
  leader: LeaderConfig;
  verdicts: ModelVerdict[];
  loggedConflicts: Set<string>;
  observe?: OrchestraObserver;
};

type ReviewAnswer = { status: "approved" } | { status: "changes"; notes: string } | { status: "failed"; message: string };

async function askDirector(ctx: VerdictCtx, contradiction: NonNullable<ReturnType<typeof arbitrate>["contradiction"]>): Promise<ModelVerdict | null> {
  const messages: ModelMessage[] = [
    { role: "system", content: directorArbitrationSystem(ctx.locale) },
    { role: "user", content: arbitrationUserPrompt(contradiction, ctx.locale) },
  ];
  let result: CompletionResult;
  try {
    result = await completeTurn({
      role: "leader",
      messages,
      temperature: 0,
      callModel: ctx.callModel,
      signal: ctx.signal,
      locale: ctx.locale,
      noteUsage: ctx.noteUsage,
      provider: ctx.leader.provider,
      model: ctx.leader.model,
    });
  } catch (error) {
    if (isAbort(error, ctx.signal) || isInsufficientCredits(error)) throw error;
    return null;
  }
  const classified = classifyVerdict(result.text ?? "");
  if (classified.stance === "unknown") return null;
  return {
    role: "director",
    name: DIRECTOR_NAME,
    text: (result.text ?? "").trim().slice(0, 1_200),
    stance: classified.stance,
    ...(classified.approach ? { approach: classified.approach } : {}),
  };
}

/** Log a split decision and let the Director's verdict win. A missing Director verdict is requested once. */
async function considerVerdict(ctx: VerdictCtx, verdict: ModelVerdict): Promise<{ contradiction?: string; decision?: string; unresolved?: string } | null> {
  if (verdict.stance === "unknown" && !verdict.approach) return null;
  ctx.verdicts.push(verdict);
  const first = arbitrate(ctx.verdicts, ctx.locale);
  if (!first.contradiction) return null;
  if (!ctx.loggedConflicts.has(first.key)) {
    ctx.loggedConflicts.add(first.key);
    ctx.pushActivity({
      id: uid("act"),
      kind: "decision",
      label: first.contradictionLabel,
      detail: first.contradictionText,
    });
    const sides = [first.contradiction.left.memberId, first.contradiction.right.memberId];
    for (const id of sides) if (id) ctx.observe?.state?.(id, "disagree");
  }
  const outcomeKey = `${first.key}:outcome`;
  if (!first.needsDirector && first.outcomeText) {
    if (!ctx.loggedConflicts.has(outcomeKey)) {
      ctx.loggedConflicts.add(outcomeKey);
      ctx.pushActivity({
        id: uid("act"),
        kind: "decision",
        label: first.outcomeLabel,
        detail: first.outcomeText,
      });
    }
    return { contradiction: first.contradictionText, decision: first.outcomeText };
  }
  if (!first.needsDirector) return { contradiction: first.contradictionText };
  const pendingKey = `${first.key}:asked`;
  if (ctx.loggedConflicts.has(pendingKey)) {
    return { contradiction: first.contradictionText, unresolved: unresolvedArbitration(ctx.locale).detail };
  }
  ctx.loggedConflicts.add(pendingKey);
  ctx.observe?.state?.(DIRECTOR_ID, "reviewing");
  const director = await askDirector(ctx, first.contradiction);
  ctx.observe?.state?.(DIRECTOR_ID, "working");
  if (!director) {
    const unresolved = unresolvedArbitration(ctx.locale);
    ctx.pushActivity({ id: uid("act"), kind: "decision", label: unresolved.label, detail: unresolved.detail });
    return { contradiction: first.contradictionText, unresolved: unresolved.detail };
  }
  ctx.verdicts.push(director);
  for (const id of [first.contradiction.left.memberId, first.contradiction.right.memberId]) if (id) ctx.observe?.state?.(id, "done");
  const settled = arbitrate(ctx.verdicts, ctx.locale);
  const detail = settled.outcomeText || director.text;
  if (!ctx.loggedConflicts.has(outcomeKey)) {
    ctx.loggedConflicts.add(outcomeKey);
    ctx.pushActivity({
      id: uid("act"),
      kind: "decision",
      label: settled.outcomeLabel || (ctx.locale === "en" ? "The Director prevails" : "El Director prevalece"),
      detail,
    });
  }
  return { contradiction: first.contradictionText, decision: detail };
}

async function askReview(ctx: VerdictCtx & { files: ProjectFile[] }, worker: Worker, goal: string, draftAnswer = ""): Promise<ReviewAnswer> {
  const copy = voice(ctx.locale);
  ctx.pushActivity({
    id: uid("act"),
    kind: "revision",
    label: copy.reviewing(shortProviderName(worker.provider)),
  });
  ctx.observe?.state?.(worker.id, "reviewing");
  // A new round looks at the new files: what an earlier round said no longer counts as a standing opinion.
  for (let index = ctx.verdicts.length - 1; index >= 0; index -= 1) if (ctx.verdicts[index]?.role === "reviewer") ctx.verdicts.splice(index, 1);
  const attached = ctx.files
    .slice(0, 6)
    .map((file) => `### ${file.name}\n${wrapUntrusted("repository-file", clip(modelViewOfFile(file, ctx.locale), 8_000, ctx.locale), file.name)}`)
    .join("\n\n");
  const ask = reviewPrompt(ctx.locale, goal, attached, draftAnswer ? clip(draftAnswer, 8_000, ctx.locale) : undefined);
  const reviewer: Worker = { ...worker, role: reviewerRole(ctx.locale) };
  const messages: ModelMessage[] = [
    { role: "system", content: buildReviewerSystem(reviewer, ctx.locale, ctx.instructions) },
    { role: "user", content: ask },
  ];
  let text = "";
  try {
    const result = await completeTurn({
      role: "worker",
      worker: reviewer,
      messages,
      temperature: 0.2,
      callModel: ctx.callModel,
      signal: ctx.signal,
      locale: ctx.locale,
      noteUsage: ctx.noteUsage,
      provider: worker.provider,
      model: worker.model,
    });
    text = result.text.trim();
  } catch (error) {
    if (isAbort(error, ctx.signal) || isInsufficientCredits(error)) throw error;
    ctx.observe?.state?.(worker.id, "offline");
    const message = reviewFailureMessage(ctx.locale, "error");
    ctx.pushActivity({ id: uid("act"), kind: "decision", label: reviewFailureLabel(ctx.locale), detail: message });
    return { status: "failed", message };
  }
  ctx.observe?.state?.(worker.id, "done");
  let parsed = parseReview(text);
  if (parsed.status === "changes") {
    // "OK" plus chatter is still an approval; anything else is cut down to a short list of faults.
    if (parseReviewAnswer(text).status === "ok") parsed = { status: "approved" };
    else {
      // parseReview flattens line breaks, so the list is rebuilt from the raw text unless the answer was JSON.
      const structured = /^\s*[{[]/.test(text) || /```/.test(text);
      const all = limitFaults(structured ? parsed.notes : text);
      const content = contentFaults(all);
      // Only content faults count. A list made only of process complaints is an approval.
      if (all.length > 0 && content.length === 0) parsed = { status: "approved" };
      else parsed = { status: "changes", notes: formatFaults(content) || parsed.notes };
    }
  }
  if (parsed.status === "failed") {
    const message = reviewFailureMessage(ctx.locale, parsed.reason);
    ctx.pushActivity({ id: uid("act"), kind: "decision", label: reviewFailureLabel(ctx.locale), detail: message });
    return { status: "failed", message };
  }
  const classified = classifyVerdict(text);
  const stance = parsed.status === "approved" ? "approve" : classified.stance === "reject" ? "reject" : "revise";
  const settled = await considerVerdict(ctx, {
    role: "reviewer",
    memberId: worker.id,
    name: shortWorkerName(worker.name),
    text: parsed.status === "changes" ? parsed.notes : text,
    stance,
    ...(classified.approach ? { approach: classified.approach } : {}),
  });
  if (settled?.unresolved) return { status: "failed", message: settled.unresolved };
  if (settled?.decision) {
    const director = [...ctx.verdicts].reverse().find((item) => item.role === "director");
    if (director?.stance === "approve") return { status: "approved" };
    if (director) return { status: "changes", notes: director.text.slice(0, 1_200) };
  }
  if (parsed.status === "approved") return { status: "approved" };
  return { status: "changes", notes: parsed.notes };
}

type SearchCtx = {
  files: ProjectFile[];
  locale: Locale;
  signal?: AbortSignal;
  githubRepo?: GithubRepoLink;
  searchRepo?: SearchRepo;
};

/** Loaded files first, then the whole repository when a search is wired, then names of files still on GitHub. */
async function runCodeSearch(ctx: SearchCtx, query: string, prefix: string): Promise<{ text: string; count: number; truncated: boolean; coverage: string }> {
  const textFiles = ctx.files.filter((file) => fileKind(file) === "text");
  const local = searchLoadedFiles(textFiles, query, prefix ? { pathPrefix: prefix } : {});
  const localNames = new Set(ctx.files.map((file) => file.name));
  const remotePaths = (ctx.githubRepo?.remoteFiles ?? []).map((file) => file.path).filter((path) => !localNames.has(path) && (!prefix || path.startsWith(prefix)));
  let remote: CodeMatch[] = [];
  let remoteFailed = false;
  if (ctx.searchRepo) {
    try {
      const found = await ctx.searchRepo(query, prefix ? { pathPrefix: prefix } : undefined);
      remote = found.matches.filter((match) => !prefix || match.path.startsWith(prefix));
      if (found.error) remoteFailed = true;
    } catch (error) {
      if (isAbort(error, ctx.signal)) throw error;
      remoteFailed = true;
    }
  }
  const merged = mergeMatches([local.matches, remote, searchRemotePaths(remotePaths, query)]);
  const text = merged.matches.map((match) => match.path + (match.line ? ":" + match.line : "") + "  " + match.text).join("\n");
  const coverage =
    ctx.searchRepo && !remoteFailed
      ? ctx.locale === "en"
        ? "whole repository"
        : "todo el repositorio"
      : ctx.locale === "en"
        ? "loaded files and the names of files still on GitHub"
        : "archivos cargados y nombres de los que siguen en GitHub";
  return { text, count: merged.matches.length, truncated: merged.truncated || local.truncated === true, coverage };
}

/** investigate_repo: one repo, one question, a short fresh context, read-only. Uses the first Equipo member, or the Director. */
async function runInvestigation(
  ctx: {
    files: ProjectFile[];
    workers: Worker[];
    leader: LeaderConfig;
    locale: Locale;
    callModel: ModelCaller;
    signal?: AbortSignal;
    githubRepo?: GithubRepoLink;
    readRemoteFile?: ReadRemoteFile;
    searchRepo?: SearchRepo;
    multiRepo?: MultiRepoTools;
    pushActivity: (activity: Activity) => void;
    noteUsage: (result: CompletionResult, provider: string, model: string, transcript: ModelMessage[], member?: string) => void;
  },
  args: JsonObject,
): Promise<Executed> {
  const multi = ctx.multiRepo!;
  const en = ctx.locale === "en";
  const alias = String(arg(args, "repo", "repository") ?? "").trim().toLowerCase();
  const question = String(arg(args, "question", "task", "instruction") ?? "").trim().slice(0, 1_000);
  if (!multi.aliases.includes(alias) || !question) {
    return {
      files: ctx.files,
      content: JSON.stringify({ ok: false, error: en ? "investigate_repo needs repo (" + multi.aliases.join(", ") + ") and question." : "investigate_repo necesita repo (" + multi.aliases.join(", ") + ") y question." }),
    };
  }
  const worker = ctx.workers[0];
  const provider = worker?.provider ?? ctx.leader.provider;
  const model = worker?.model ?? ctx.leader.model;
  const member = worker?.id ?? DIRECTOR_ID;
  const label = multi.labels?.[alias] ?? alias;
  ctx.pushActivity({ id: uid("act"), kind: "delegate", label: en ? "Investigating " + alias : "Investigando " + alias, detail: question.slice(0, 180) });
  const result = await investigateRepo({
    alias,
    repoLabel: label,
    primary: alias === multi.aliases[0],
    aliases: multi.aliases,
    question,
    locale: ctx.locale,
    files: ctx.files.filter((file) => fileKind(file) === "text"),
    remotePaths: (ctx.githubRepo?.remoteFiles ?? []).map((file) => file.path),
    ...(ctx.searchRepo ? { search: ctx.searchRepo } : {}),
    ...(ctx.readRemoteFile ? { read: ctx.readRemoteFile } : {}),
    signal: ctx.signal,
    call: async (messages, tools) => {
      const response = await ctx.callModel({ role: worker ? "worker" : "leader", ...(worker ? { worker } : {}), messages, tools, temperature: 0.2, signal: ctx.signal });
      ctx.noteUsage(response, response.provider ?? provider, response.model ?? model, messages, member);
      return response;
    },
    onStep: (kind, detail) =>
      ctx.pushActivity({ id: uid("act"), kind: kind === "search" ? "list_files" : "read_file", label: (kind === "search" ? (en ? "Searched " : "Buscó en ") : en ? "Read " : "Leyó ") + alias, detail }),
  });
  return {
    files: ctx.files,
    content: JSON.stringify({
      ok: true,
      repo: alias,
      paths: en ? "Paths are inside " + alias + ". Cite them as " + alias + ":path:line." : "Las rutas son de " + alias + ". Cítalas como " + alias + ":ruta:línea.",
      ...(result.partial ? { partial: true } : {}),
      read: result.read,
      findings: wrapUntrusted("tool-output", result.findings.slice(0, 6_000), alias),
    }),
  };
}

/** The file, fetching it from GitHub when it is not loaded yet. */
async function loadProjectFile(
  ctx: { files: ProjectFile[]; readRemoteFile?: ReadRemoteFile; signal?: AbortSignal; now: () => number; locale: Locale },
  filename: string,
): Promise<{ files: ProjectFile[]; file?: ProjectFile }> {
  const existing = ctx.files.find((item) => item.name === filename);
  if (existing || !ctx.readRemoteFile || !isReadableRepoPath(filename)) return { files: ctx.files, ...(existing ? { file: existing } : {}) };
  let fetched: { content: string } | { error: string };
  try {
    fetched = await ctx.readRemoteFile(filename);
  } catch (error) {
    if (isAbort(error, ctx.signal) || isInsufficientCredits(error)) throw error;
    return { files: ctx.files };
  }
  if (!("content" in fetched) || typeof fetched.content !== "string" || fetched.content.includes("\0") || fetched.content.length > 200_000) {
    return { files: ctx.files };
  }
  try {
    const written = applyFileWrite(ctx.files, filename, fetched.content, voice(ctx.locale).remoteSaved, ctx.now(), ctx.locale, undefined, { allowRelativePaths: true });
    return { files: written.files, file: written.files.find((item) => item.name === written.name) };
  } catch {
    return { files: ctx.files };
  }
}

async function executeTool(ctx: {
  call: ToolCall;
  files: ProjectFile[];
  workers: Worker[];
  delegates: Map<string, number>;
  revisionNotified: Set<string>;
  maxRevisions: number;
  locale: Locale;
  instructions: string;
  callModel: ModelCaller;
  signal?: AbortSignal;
  now: () => number;
  pushActivity: (activity: Activity) => void;
  noteUsage: (result: CompletionResult, provider: string, model: string, transcript: ModelMessage[], member?: string) => void;
  allowRelativePaths?: boolean;
  responseTruncated?: boolean;
  githubRepo?: GithubRepoLink;
  readRemoteFile?: ReadRemoteFile;
  searchRepo?: SearchRepo;
  multiRepo?: MultiRepoTools;
  incomplete: Set<string>;
  markCut: () => void;
  userMessage?: string;
  reviewer?: Worker;
  reviewState?: ReviewState;
  limits?: RunLimits;
  canReview?: boolean;
  leader: LeaderConfig;
  verdicts: ModelVerdict[];
  loggedConflicts: Set<string>;
  observe?: OrchestraObserver;
}): Promise<Executed> {
  const name = ctx.call.name.trim().toLowerCase();
  const args = withRepoPaths(ctx.call.arguments ?? {}, ctx.multiRepo);
  const copy = voice(ctx.locale);

  if (name === "investigate_repo" && ctx.multiRepo) {
    return runInvestigation(ctx, args);
  }

  if (name === "search_code") {
    const query = cleanQuery(arg(args, "query", "q", "text", "pattern"));
    const prefix = typeof args.path_prefix === "string" ? args.path_prefix.trim().slice(0, 200) : "";
    if (!query) {
      return { files: ctx.files, content: JSON.stringify({ ok: false, error: ctx.locale === "en" ? "Say what to search for." : "Di qué buscar." }) };
    }
    const found = await runCodeSearch(ctx, query, prefix);
    ctx.pushActivity({
      id: uid("act"),
      kind: "list_files",
      label: ctx.locale === "en" ? "Director searched the code" : "El Director buscó en el código",
      detail: query + " · " + found.count,
    });
    return {
      files: ctx.files,
      content: JSON.stringify({
        ok: true,
        query,
        count: found.count,
        ...(found.truncated ? { truncated: true } : {}),
        coverage: found.coverage,
        results: wrapUntrusted("repository-file", found.text || (ctx.locale === "en" ? "(no matches)" : "(sin resultados)"), "search"),
      }),
    };
  }

  if (name === "edit_file") {
    const filename = storedFileName(String(arg(args, "filename", "file", "name", "path") ?? ""), ctx.allowRelativePaths === true);
    const oldText = arg(args, "old_text", "oldText", "old", "find");
    const newText = arg(args, "new_text", "newText", "new", "replace");
    const summary = String(arg(args, "summary", "change") ?? copy.updateSummary).slice(0, 240);
    if (!filename || typeof oldText !== "string" || typeof newText !== "string") {
      return {
        files: ctx.files,
        content: JSON.stringify({ ok: false, error: ctx.locale === "en" ? "edit_file needs filename, old_text and new_text." : "edit_file necesita filename, old_text y new_text." }),
      };
    }
    const loaded = await loadProjectFile(ctx, filename);
    if (!loaded.file || fileKind(loaded.file) !== "text") {
      ctx.pushActivity({ id: uid("act"), kind: "notice", label: copy.missingFile, detail: filename });
      return { files: loaded.files, content: JSON.stringify({ ok: false, error: copy.missingFileError(filename) }) };
    }
    const outcome = applyTextEdit(loaded.file.content, oldText, newText, args.replace_all === true);
    if (!outcome.ok) {
      ctx.pushActivity({ id: uid("act"), kind: "notice", label: copy.notSaved, filename, detail: editErrorMessage(ctx.locale, outcome) });
      return { files: loaded.files, content: JSON.stringify({ ok: false, error: editErrorMessage(ctx.locale, outcome) }) };
    }
    return executeTool({
      ...ctx,
      files: loaded.files,
      call: { ...ctx.call, name: "write_file", arguments: { filename, content: outcome.content, summary } },
    });
  }

  if (name === "list_files") {
    const localNames = new Set(ctx.files.map((file) => file.name));
    const listed = ctx.files.map((file) => {
      const kind = fileKind(file);
      const view = kind === "text" ? file.content : modelViewOfFile(file, ctx.locale);
      return {
        name: file.name,
        kind,
        bytes: typeof file.size === "number" ? file.size : view.length,
        characters: kind === "text" ? file.content.length : view.length,
      };
    });
    const remote = (ctx.githubRepo?.remoteFiles ?? []).filter((file) => !localNames.has(file.path) && isReadableRepoPath(file.path));
    // A large repo would not fit in the model's context: list the first remote files and point at search_code.
    const remoteListed = remote.slice(0, REMOTE_LIST_LIMIT).map((file) => ({
      name: file.path,
      kind: "text" as const,
      bytes: file.size,
      characters: file.size,
      remote: true,
    }));
    const files = [...listed, ...remoteListed];
    const detail = listed.length
      ? `${listed.map((file) => file.name).join(", ")}${remote.length ? ` · ${copy.remoteMore(remote.length)}` : ""}`
      : remote.length
        ? copy.remoteMore(remote.length)
        : copy.emptyFiles;
    ctx.pushActivity({
      id: uid("act"),
      kind: "list_files",
      label: copy.listed,
      detail,
    });
    return {
      files: ctx.files,
      content: JSON.stringify({
        ok: true,
        files,
        ...(remote.length ? { remoteCount: remote.length } : {}),
        ...(remote.length > REMOTE_LIST_LIMIT
          ? {
              remoteNotListed: remote.length - REMOTE_LIST_LIMIT,
              hint: ctx.locale === "en" ? "Too many files to list. Use search_code to find the one you need." : "Hay demasiados archivos para listarlos. Usa search_code para encontrar el que necesitas.",
            }
          : {}),
        ...(ctx.githubRepo?.treeTruncated ? { treeTruncated: true } : {}),
      }),
    };
  }

  if (name === "read_file") {
    const filename = storedFileName(String(arg(args, "filename", "file", "name") ?? ""), ctx.allowRelativePaths === true);
    let filesNow = ctx.files;
    let file = filename ? filesNow.find((item) => item.name === filename) : undefined;
    if (filename && !file && ctx.readRemoteFile && isReadableRepoPath(filename)) {
      let fetched: { content: string } | { error: string };
      try {
        fetched = await ctx.readRemoteFile(filename);
      } catch (error) {
        if (isAbort(error, ctx.signal) || isInsufficientCredits(error)) throw error;
        fetched = { error: copy.remoteFail };
      }
      if ("content" in fetched && typeof fetched.content === "string" && !fetched.content.includes("\0") && fetched.content.length <= 200_000) {
        try {
          const written = applyFileWrite(filesNow, filename, fetched.content, copy.remoteSaved, ctx.now(), ctx.locale, undefined, {
            allowRelativePaths: true,
          });
          filesNow = written.files;
          file = filesNow.find((item) => item.name === written.name);
        } catch {
          file = undefined;
        }
      }
    }
    if (!filename || !file) {
      ctx.pushActivity({
        id: uid("act"),
        kind: "notice",
        label: copy.missingFile,
        detail: filename || copy.noName,
      });
      const didYouMean = filename ? suggestPaths(filename, [...filesNow.map((item) => item.name), ...(ctx.githubRepo?.remoteFiles ?? []).map((item) => item.path)]) : [];
      return {
        files: filesNow,
        content: JSON.stringify({
          ok: false,
          error:
            ctx.readRemoteFile && filename && isReadableRepoPath(filename)
              ? copy.remoteFail
              : copy.missingFileError(filename || (ctx.locale === "en" ? "that file" : "ese archivo")),
          ...(didYouMean.length ? { did_you_mean: didYouMean } : {}),
        }),
      };
    }
    const view = modelViewOfFile(file, ctx.locale);
    const window = readLineWindow(view, arg(args, "start_line", "startLine"), arg(args, "line_count", "lineCount"), READ_CHAR_LIMIT, true);
    const ranged = window.from > 1 || window.more;
    const fetchedRemote = !ctx.files.some((item) => item.name === file.name);
    ctx.pushActivity({
      id: uid("act"),
      kind: "read_file",
      label: copy.read,
      filename: file.name,
      detail: view.slice(0, 180),
    });
    return {
      files: filesNow,
      content: JSON.stringify({
        ok: true,
        filename: file.name,
        ...(ranged
          ? { lines: window.from + "-" + window.to, totalLines: window.totalLines, more: window.more, ...(window.more ? { next_start_line: window.to + 1 } : {}) }
          : {}),
        content: wrapUntrusted(fetchedRemote ? "remote-content" : "repository-file", clip(window.text, READ_CHAR_LIMIT, ctx.locale), file.name),
      }),
    };
  }

  if (name === "delegate_to_worker") {
    return delegate(ctx, args);
  }

  if (name === "write_file") {
    const filename = String(arg(args, "filename", "file", "name") ?? "");
    const rawContent = arg(args, "content", "text", "body");
    // A whole file copied from read_file with its "12| " line numbers: save it without them.
    const content = typeof rawContent === "string" ? stripLineNumbers(rawContent, 3) ?? rawContent : rawContent;
    const summary = String(arg(args, "summary", "change") ?? copy.updateSummary).slice(0, 240);
    if (ctx.responseTruncated) {
      ctx.pushActivity({
        id: uid("act"),
        kind: "notice",
        label: copy.truncated,
        ...(filename.trim() ? { detail: filename.trim().slice(0, 180) } : {}),
      });
      return {
        files: ctx.files,
        content: JSON.stringify({ ok: false, truncated: true, error: copy.truncated }),
      };
    }
    if (typeof content !== "string" || !content.trim()) {
      ctx.pushActivity({
        id: uid("act"),
        kind: "notice",
        label: copy.notSaved,
        detail: copy.emptyBody,
      });
      return { files: ctx.files, content: JSON.stringify({ ok: false, error: copy.emptyError }) };
    }
    if (ctx.incomplete.has(content.trim())) {
      ctx.markCut();
      ctx.pushActivity({
        id: uid("act"),
        kind: "notice",
        label: copy.notSaved,
        detail: copy.incompleteSave,
      });
      return { files: ctx.files, content: JSON.stringify({ ok: false, error: copy.incompleteSave }) };
    }
    try {
      const written = applyFileWrite(ctx.files, filename, content, summary, ctx.now(), ctx.locale, undefined, {
        allowRelativePaths: ctx.allowRelativePaths === true,
      });
      const quiet = ctx.limits ? ctx.limits.tracker.observe("file:" + written.name, content) : false;
      if (!written.changed) {
        ctx.pushActivity({
          id: uid("act"),
          kind: "notice",
          label: copy.noChange,
          filename: written.name,
          detail: copy.already,
        });
        if (quiet) markNoChange(ctx);
        return {
          files: ctx.files,
          content: JSON.stringify({
            ok: true,
            filename: written.name,
            changed: false,
            summary,
            ...(quiet ? { stop: true, note: copy.stopNoChangeAsk } : {}),
          }),
        };
      }
      ctx.pushActivity({
        id: uid("act"),
        kind: "write_file",
        label: written.created ? copy.created : copy.updated,
        filename: written.name,
        detail: summary,
      });
      if (ctx.reviewState) {
        ctx.reviewState.wrote = true;
        if (isVerifiableWrite(written.name, content)) ctx.reviewState.verifiable = true;
      }
      if (quiet) markNoChange(ctx);
      return {
        files: written.files,
        content: JSON.stringify({
          ok: true,
          filename: written.name,
          created: written.created,
          changed: true,
          summary,
          ...(quiet ? { stop: true, note: copy.stopNoChangeAsk } : {}),
        }),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : copy.saveFail;
      ctx.pushActivity({ id: uid("act"), kind: "notice", label: copy.notSaved, detail: message });
      return { files: ctx.files, content: JSON.stringify({ ok: false, error: message }) };
    }
  }

  if (name === "finish") {
    const message = String(arg(args, "message", "text") ?? "").trim().slice(0, 16_000);
    const reviewer = ctx.reviewer;
    const state = ctx.reviewState;
    const limits = ctx.limits;
    // One review round by default, only when something checkable was produced (a verifiable file write OR a verifiable chat deliverable), and never after a "nothing changed" stop.
    const verifiableOutput = state ? (state.wrote ? state.verifiable : isVerifiableAnswer(message)) : false;
    const wantsReview =
      reviewer && state && limits && verifiableOutput && limits.rounds < limits.maxReviewRounds && limits.stop !== "no_change";
    if (wantsReview && reviewer && state && limits) {
      if (!ctx.canReview) {
        if (state.unverified) {
          return {
            files: ctx.files,
            content: JSON.stringify({ ok: false, approved: false, reviewFailed: true, error: state.unverified }),
          };
        }
      } else if (state.unverified && limits.attempts > limits.maxReviewRounds) {
        // The reviewer already failed to answer twice. Close honestly instead of asking again.
        return { files: ctx.files, content: JSON.stringify({ ok: true }), finish: (message || copy.ready) + "\n\n" + copy.reviewUnverified };
      } else {
        limits.attempts += 1;
        ctx.observe?.review?.({ round: limits.rounds + 1, max: limits.maxReviewRounds });
        const outcome = await askReview(ctx, reviewer, ctx.userMessage ?? "", message);
        if (outcome.status === "failed") {
          state.unverified = outcome.message;
          return {
            files: ctx.files,
            content: JSON.stringify({ ok: false, approved: false, reviewFailed: true, error: outcome.message }),
          };
        }
        const reviewedFileWrite = state.wrote;
        state.unverified = undefined;
        limits.rounds += 1;
        state.wrote = false;
        state.verifiable = false;
        if (outcome.status === "changes") {
          return {
            files: ctx.files,
            content: JSON.stringify({
              ok: false,
              review: outcome.notes,
              error:
                ctx.locale === "en"
                  ? reviewedFileWrite
                    ? "Fix only these faults, then finish. Do not ask for another review."
                    : "Fix only these faults in your answer and call finish with the complete corrected answer. Do not edit source files and do not ask for another review."
                  : reviewedFileWrite
                    ? "Arregla solo estos fallos y luego cierra. No pidas otra revisión."
                    : "Arregla solo estos fallos en tu respuesta y llama a finish con la respuesta completa corregida. No edites los archivos fuente ni pidas otra revisión.",
            }),
          };
        }
      }
    }
    return { files: ctx.files, content: JSON.stringify({ ok: true }), finish: message || copy.ready };
  }

  ctx.pushActivity({
    id: uid("act"),
    kind: "notice",
    label: copy.unknownStep,
    detail: name,
  });
  return {
    files: ctx.files,
    content: JSON.stringify({ ok: false, error: copy.unknownTool(name) }),
  };
}

async function delegate(
  ctx: {
    call: ToolCall;
    files: ProjectFile[];
    workers: Worker[];
    delegates: Map<string, number>;
    revisionNotified: Set<string>;
    maxRevisions: number;
    locale: Locale;
    instructions: string;
    callModel: ModelCaller;
    signal?: AbortSignal;
    allowRelativePaths?: boolean;
    pushActivity: (activity: Activity) => void;
    noteUsage: (result: CompletionResult, provider: string, model: string, transcript: ModelMessage[], member?: string) => void;
    incomplete?: Set<string>;
    markCut?: () => void;
    leader: LeaderConfig;
    verdicts: ModelVerdict[];
    loggedConflicts: Set<string>;
    observe?: OrchestraObserver;
    limits?: RunLimits;
    githubRepo?: GithubRepoLink;
    searchRepo?: SearchRepo;
  },
  args: JsonObject,
): Promise<Executed> {
  const copy = voice(ctx.locale);
  const workerId = String(arg(args, "worker_id", "workerId", "id") ?? "");
  const instruction = String(arg(args, "instruction", "task", "prompt") ?? "").trim();
  const fileNames = asFileList(arg(args, "file_names", "fileNames", "files"));
  const searchQuery = cleanQuery(arg(args, "search_query", "searchQuery", "search"));
  const worker = ctx.workers.find((item) => item.id === workerId);

  if (!worker) {
    ctx.pushActivity({
      id: uid("act"),
      kind: "notice",
      label: copy.workerMissing,
      detail: workerId || copy.noId,
    });
    return {
      files: ctx.files,
      content: JSON.stringify({ ok: false, error: copy.workerMissingError }),
    };
  }
  if (!instruction) {
    return {
      files: ctx.files,
      content: JSON.stringify({ ok: false, error: copy.missingInstruction }),
    };
  }

  const prior = ctx.delegates.get(worker.id) ?? 0;
  if (prior >= 1 + ctx.maxRevisions) {
    if (!ctx.revisionNotified.has(worker.id)) {
      ctx.revisionNotified.add(worker.id);
      ctx.pushActivity({
        id: uid("act"),
        kind: "notice",
        label: copy.revisionCap(shortWorkerName(worker.name)),
        detail: copy.revisionDetail(ctx.maxRevisions),
      });
    }
    return {
      files: ctx.files,
      content: JSON.stringify({
        ok: false,
        error: copy.revisionError(ctx.maxRevisions),
      }),
    };
  }

  const isRevision = prior >= 1;
  ctx.delegates.set(worker.id, prior + 1);
  const attached: { name: string; content: string }[] = [];
  const missing: string[] = [];
  for (const raw of fileNames) {
    const filename = ctx.allowRelativePaths ? storedFileName(raw, true) ?? "" : sanitizeFilename(raw) ?? raw.trim();
    const file = ctx.files.find((item) => item.name === filename);
    if (!file) missing.push(filename);
    else attached.push({ name: file.name, content: wrapUntrusted("repository-file", clip(modelViewOfFile(file, ctx.locale), READ_CHAR_LIMIT, ctx.locale), file.name) });
  }

  let searchBlock = "";
  if (searchQuery) {
    const found = await runCodeSearch(ctx, searchQuery, "");
    searchBlock = (ctx.locale === "en" ? "Code search for " : "Búsqueda en el código de ") + JSON.stringify(searchQuery) + ":\n" + wrapUntrusted("repository-file", found.text || (ctx.locale === "en" ? "(no matches)" : "(sin resultados)"), "search");
  }

  ctx.pushActivity({
    id: uid("act"),
    kind: isRevision ? "revision" : "delegate",
    label: isRevision ? copy.revision(shortWorkerName(worker.name)) : copy.delegated(shortWorkerName(worker.name)),
    detail: instruction,
  });

  const userContent = [
    `Instrucción:\n${instruction}`,
    attached.length
      ? `Archivos:\n\n${attached.map((file) => `### ${file.name}\n${file.content}`).join("\n\n")}`
      : "Archivos: (ninguno)",
    missing.length ? `No encontré: ${missing.join(", ")}` : "",
    searchBlock,
  ]
    .filter(Boolean)
    .join("\n\n");

  const workerMessages: ModelMessage[] = [
    { role: "system", content: buildWorkerSystem(worker, ctx.locale, ctx.instructions) },
    { role: "user", content: userContent },
  ];
  ctx.observe?.state?.(worker.id, "working", firstSentence(instruction, 90));
  let result: CompletionResult;
  try {
    result = await completeTurn({
      role: "worker",
      worker,
      messages: workerMessages,
      temperature: 0.4,
      callModel: ctx.callModel,
      signal: ctx.signal,
      locale: ctx.locale,
      noteUsage: ctx.noteUsage,
      provider: worker.provider,
      model: worker.model,
    });
  } catch (error) {
    if (isAbort(error, ctx.signal) || isInsufficientCredits(error)) throw error;
    ctx.observe?.state?.(worker.id, "offline");
    const message = error instanceof Error ? error.message : copy.workerSilent;
    return { files: ctx.files, content: JSON.stringify({ ok: false, error: message }) };
  }
  ctx.observe?.state?.(worker.id, "done", firstSentence(instruction, 90));

  const output = result.text.trim().slice(0, WORKER_CHAR_LIMIT);
  const classified = classifyVerdict(output);
  const settled = await considerVerdict(ctx, {
    role: "builder",
    memberId: worker.id,
    name: shortWorkerName(worker.name),
    text: output || copy.emptyReply,
    stance: classified.stance,
    ...(classified.approach ? { approach: classified.approach } : {}),
  });
  const arbitration = settled
    ? {
        ...(settled.contradiction ? { contradiction: settled.contradiction } : {}),
        ...(settled.decision ? { directorDecision: settled.decision } : {}),
        ...(settled.unresolved ? { unresolved: settled.unresolved } : {}),
      }
    : {};
  if (result.truncated) {
    if (output) ctx.incomplete?.add(output);
    ctx.markCut?.();
    ctx.pushActivity({ id: uid("act"), kind: "notice", label: copy.truncated, detail: shortWorkerName(worker.name) });
    return {
      files: ctx.files,
      content: JSON.stringify({
        ok: false,
        truncated: true,
        incomplete: true,
        error: copy.truncated,
        worker_id: worker.id,
        worker_name: worker.name,
        output,
        ...arbitration,
      }),
    };
  }
  const quiet = output && ctx.limits ? ctx.limits.tracker.observe("worker:" + worker.id, output) : false;
  if (quiet) markNoChange(ctx);
  return {
    files: ctx.files,
    content: JSON.stringify({
      ok: true,
      worker_id: worker.id,
      worker_name: worker.name,
      output: output || copy.emptyReply,
      ...(quiet ? { stop: true, note: copy.stopNoChangeAsk } : {}),
      ...arbitration,
    }),
  };
}
