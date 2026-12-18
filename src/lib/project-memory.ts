import type { Arbitration } from "@/lib/arbitration";
import type { Locale } from "@/lib/i18n";
import {
  createProjectBrief,
  parseProjectBrief,
  type AcceptanceCriterion,
  type ProjectBrief,
  type QuestionCode,
} from "@/lib/project-brief";

export type DecisionKind = "director" | "user" | "architecture";

export type MemoryDecision = {
  id: string;
  kind: DecisionKind;
  summary: string;
  rationale: string;
  at: number;
  contradictionKey?: string;
  topic?: string;
};

export type GoalRevision = {
  version: number;
  goal: string;
  at: number;
};

export type ProjectMemory = {
  originalGoal: string;
  currentGoal: string;
  goalHistory: GoalRevision[];
  decisions: MemoryDecision[];
  constraints: string[];
  criteria: AcceptanceCriterion[];
  retiredCriteria: AcceptanceCriterion[];
  compactedSummary: string;
  models?: { director?: string; builder?: string };
  /** Set only when the Director or builder model actually changes mid-project. */
  lastSwitchAt?: number;
  updatedAt: number;
};

export type GoalChange = {
  unchanged: boolean;
  previousGoal: string;
  nextGoal: string;
  version: number;
  kept: string[];
  removed: string[];
  added: string[];
  keptConstraints: string[];
  removedConstraints: string[];
  addedConstraints: string[];
  keptNonGoals: string[];
  /** Existing files stay unless a later, explicit approval names them. */
  keepsCode: true;
  destructiveApproved: boolean;
};

const SUMMARY_LIMIT = 900;

function stableId(prefix: string, text: string): string {
  let hash = 2166136261;
  const value = text.trim().toLowerCase();
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(36)}`;
}

function clean(text: string, max = 400): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

function cloneCriterion(item: AcceptanceCriterion): AcceptanceCriterion {
  return { ...item, ...(item.evidence ? { evidence: item.evidence } : {}) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function renderMemorySummary(memory: ProjectMemory, locale: Locale): string {
  const lines: string[] = [];
  const goal = clean(memory.currentGoal, 240);
  if (goal) lines.push(locale === "en" ? `Current goal: ${goal}` : `Objetivo actual: ${goal}`);
  if (memory.goalHistory.length > 1) {
    lines.push(locale === "en" ? "The goal was updated. Follow the current one." : "El objetivo se actualizó. Sigue el actual.");
  }
  if (memory.lastSwitchAt && memory.models?.director) {
    lines.push(
      locale === "en"
        ? `The Director model changed. Continue from the current goal. Director model: ${memory.models.director}.`
        : `Cambió el modelo del Director. Sigue desde el objetivo actual. Modelo del Director: ${memory.models.director}.`,
    );
  }
  const constraints = memory.constraints.slice(0, 5);
  if (constraints.length > 0) {
    lines.push(locale === "en" ? `Limits: ${constraints.join("; ")}.` : `Límites: ${constraints.join("; ")}.`);
  }
  const open = memory.criteria.filter((item) => item.status !== "verified").slice(0, 6);
  const verified = memory.criteria.filter((item) => item.status === "verified").length;
  if (verified > 0) {
    lines.push(locale === "en" ? `${verified} checks already confirmed.` : `${verified} comprobaciones ya hechas.`);
  }
  if (open.length > 0) {
    const label = locale === "en" ? "Still open" : "Sigue abierto";
    lines.push(`${label}: ${open.map((item) => item.text).join("; ")}.`);
  }
  const visible = currentDecisions(memory.decisions).slice(-6);
  for (const decision of visible) {
    const summary = clean(decision.summary, 160);
    if (!summary) continue;
    lines.push(summary);
  }
  return lines.join("\n").slice(0, SUMMARY_LIMIT);
}

function currentDecisions(decisions: MemoryDecision[]): MemoryDecision[] {
  const latestTopic = new Map<string, MemoryDecision>();
  const rest: MemoryDecision[] = [];
  for (const decision of decisions) {
    if (decision.kind === "architecture" && decision.topic) latestTopic.set(decision.topic, decision);
    else rest.push(decision);
  }
  return [...rest, ...latestTopic.values()].sort((left, right) => left.at - right.at);
}

export function compactMemory(memory: ProjectMemory, locale: Locale = "es"): ProjectMemory {
  const next: ProjectMemory = {
    ...memory,
    goalHistory: memory.goalHistory.slice(0, 30),
    decisions: memory.decisions.slice(-40),
    constraints: memory.constraints.slice(0, 8),
    criteria: memory.criteria.slice(0, 8).map(cloneCriterion),
    retiredCriteria: memory.retiredCriteria.slice(-20).map(cloneCriterion),
    updatedAt: memory.updatedAt,
    compactedSummary: "",
  };
  next.compactedSummary = renderMemorySummary(next, locale);
  return next;
}

export function openProjectMemory(brief: ProjectBrief, at: number, locale: Locale = "es"): ProjectMemory {
  return compactMemory(
    {
      originalGoal: brief.goal,
      currentGoal: brief.goal,
      goalHistory: [{ version: 1, goal: brief.goal, at }],
      decisions: [],
      constraints: [...brief.constraints],
      criteria: brief.criteria.map(cloneCriterion),
      retiredCriteria: [],
      compactedSummary: "",
      updatedAt: at,
    },
    locale,
  );
}

export function memoryPrompt(memory: ProjectMemory | undefined, locale: Locale): string {
  if (!memory) return "";
  return renderMemorySummary(memory, locale);
}

export function continuityInstructions(base: string, memory: ProjectMemory | undefined, locale: Locale): string {
  const extra = memoryPrompt(memory, locale);
  if (!extra) return base;
  const label = locale === "en" ? "Project memory (current facts only):" : "Memoria del proyecto (solo lo que sigue vigente):";
  const block = `${label}\n${extra}`;
  return base.trim() ? `${base.trim()}\n\n${block}` : block;
}

export function ensureProjectContinuity(
  project: { brief?: ProjectBrief; memory?: ProjectMemory; instructions?: string },
  goal: string,
  locale: Locale,
  at: number,
): { brief?: ProjectBrief; memory?: ProjectMemory } {
  if (project.brief && project.memory) return { brief: project.brief, memory: project.memory };
  const text = goal.trim() || project.instructions?.trim() || "";
  if (!text) return { brief: project.brief, memory: project.memory };
  const brief = project.brief ?? createProjectBrief({ goal: text, instructions: project.instructions, at, locale });
  const memory = project.memory ?? openProjectMemory(brief, at, locale);
  return { brief, memory };
}

function pushDecision(memory: ProjectMemory, decision: MemoryDecision, locale: Locale): ProjectMemory {
  if (decision.kind === "director" && decision.contradictionKey) {
    if (memory.decisions.some((item) => item.contradictionKey === decision.contradictionKey)) return memory;
  }
  return compactMemory({ ...memory, decisions: [...memory.decisions, decision], updatedAt: decision.at }, locale);
}

export function recordDecision(
  memory: ProjectMemory,
  input: {
    kind: DecisionKind;
    summary: string;
    rationale: string;
    at: number;
    contradictionKey?: string;
    topic?: string;
    locale?: Locale;
  },
): ProjectMemory {
  const summary = clean(input.summary, 240);
  const rationale = clean(input.rationale, 400);
  if (!summary) return memory;
  const id = stableId("d", `${input.kind}:${input.contradictionKey ?? input.topic ?? summary}:${input.at}`);
  return pushDecision(
    memory,
    {
      id,
      kind: input.kind,
      summary,
      rationale: rationale || summary,
      at: input.at,
      ...(input.contradictionKey ? { contradictionKey: input.contradictionKey.slice(0, 200) } : {}),
      ...(input.topic ? { topic: clean(input.topic, 80) } : {}),
    },
    input.locale ?? "es",
  );
}

export function recordDirectorArbitration(memory: ProjectMemory, arbitration: Arbitration, at: number, locale: Locale = "es"): ProjectMemory {
  if (!arbitration.contradiction || !arbitration.key) return memory;
  const summary = clean(arbitration.outcomeText || arbitration.contradictionText, 240);
  if (!summary) return memory;
  return recordDecision(memory, {
    kind: "director",
    summary,
    rationale: arbitration.contradictionText || summary,
    at,
    contradictionKey: arbitration.key,
    locale,
  });
}

export function recordUserConfirmation(memory: ProjectMemory, input: { summary: string; rationale: string; at: number; locale?: Locale }): ProjectMemory {
  return recordDecision(memory, { kind: "user", summary: input.summary, rationale: input.rationale, at: input.at, locale: input.locale });
}

export function recordArchitectureChoice(
  memory: ProjectMemory,
  input: { summary: string; rationale: string; topic: string; at: number; locale?: Locale },
): ProjectMemory {
  return recordDecision(memory, {
    kind: "architecture",
    summary: input.summary,
    rationale: input.rationale,
    topic: input.topic,
    at: input.at,
    locale: input.locale,
  });
}

export function switchMemoryModels(
  memory: ProjectMemory,
  models: { director?: string; builder?: string },
  at: number,
  locale: Locale = "es",
): ProjectMemory {
  const director = models.director?.trim().slice(0, 120) || undefined;
  const builder = models.builder?.trim().slice(0, 120) || undefined;
  const previous = memory.models;
  const same = previous?.director === director && previous?.builder === builder;
  if (previous && same) return memory;
  const switched = Boolean(previous && (previous.director !== director || previous.builder !== builder));
  return compactMemory(
    {
      ...memory,
      models: { ...(director ? { director } : {}), ...(builder ? { builder } : {}) },
      ...(switched ? { lastSwitchAt: at } : {}),
      updatedAt: at,
    },
    locale,
  );
}

export function syncMemoryCriteria(memory: ProjectMemory, brief: ProjectBrief, locale: Locale = "es"): ProjectMemory {
  return compactMemory(
    {
      ...memory,
      criteria: brief.criteria.map(cloneCriterion),
      constraints: [...brief.constraints],
      updatedAt: brief.updatedAt || memory.updatedAt,
    },
    locale,
  );
}

function norm(text: string): string {
  return text.trim().toLowerCase();
}

function explicitlyDropped(item: string, goal: string): boolean {
  const goalNorm = norm(goal);
  if (!/\b(ya no|no hace falta|without|drop|quita|quitar|remove)\b/.test(goalNorm)) return false;
  const words = norm(item).split(/[^a-záéíóúñ0-9]+/i).filter((word) => word.length > 4);
  return words.some((word) => goalNorm.includes(word));
}

function mergeCarried(previous: string[], incoming: string[], goal: string): { kept: string[]; removed: string[]; added: string[]; merged: string[] } {
  const removed = previous.filter((item) => explicitlyDropped(item, goal));
  const kept = previous.filter((item) => !removed.some((itemRemoved) => norm(itemRemoved) === norm(item)));
  const added = incoming.filter((item) => !kept.some((itemKept) => norm(itemKept) === norm(item)) && !removed.some((itemRemoved) => norm(itemRemoved) === norm(item)));
  const merged: string[] = [];
  for (const item of [...kept, ...added]) {
    if (merged.some((saved) => norm(saved) === norm(item))) continue;
    merged.push(item);
    if (merged.length >= 8) break;
  }
  return { kept, removed, added, merged };
}

export function proposeGoalUpdate(
  memory: ProjectMemory,
  brief: ProjectBrief,
  nextGoal: string,
  at: number,
  locale: Locale,
  options?: { destructive?: boolean },
): { memory: ProjectMemory; brief: ProjectBrief; change: GoalChange } {
  const goal = clean(nextGoal, 2_000);
  const previousGoal = memory.currentGoal;
  const base: GoalChange = {
    unchanged: true,
    previousGoal,
    nextGoal: goal || previousGoal,
    version: memory.goalHistory.at(-1)?.version ?? 1,
    kept: brief.criteria.map((item) => item.text),
    removed: [],
    added: [],
    keptConstraints: [...brief.constraints],
    removedConstraints: [],
    addedConstraints: [],
    keptNonGoals: [...brief.nonGoals],
    keepsCode: true,
    destructiveApproved: false,
  };
  if (!goal || norm(goal) === norm(previousGoal)) return { memory, brief, change: base };

  const fresh = createProjectBrief({ goal, instructions: "", at, locale });
  const constraints = mergeCarried(brief.constraints, fresh.constraints, goal);
  const nonGoals = mergeCarried(brief.nonGoals, fresh.nonGoals, goal);
  const previousById = new Map(brief.criteria.map((item) => [item.id, item]));
  const criteria = fresh.criteria.map((item) => {
    const prior = previousById.get(item.id);
    if (!prior) return item;
    return { ...item, status: prior.status, ...(prior.evidence ? { evidence: prior.evidence } : {}) };
  });
  const nextIds = new Set(criteria.map((item) => item.id));
  const removed = brief.criteria.filter((item) => !nextIds.has(item.id));
  const added = criteria.filter((item) => !previousById.has(item.id)).map((item) => item.text);
  const kept = criteria.filter((item) => previousById.has(item.id)).map((item) => item.text);
  const nextBrief: ProjectBrief = {
    ...fresh,
    nonGoals: nonGoals.merged,
    constraints: constraints.merged,
    criteria,
    questions: fresh.questions.length > 0 ? fresh.questions : [],
  };
  const version = (memory.goalHistory.at(-1)?.version ?? 1) + 1;
  const revision: GoalRevision = { version, goal, at };
  const noted = recordUserConfirmation(
    {
      ...memory,
      currentGoal: goal,
      goalHistory: [...memory.goalHistory, revision],
      constraints: [...constraints.merged],
      criteria: criteria.map(cloneCriterion),
      retiredCriteria: [...memory.retiredCriteria, ...removed.map(cloneCriterion)],
      updatedAt: at,
    },
    {
      summary: goal,
      rationale: locale === "en" ? "The person updated the goal." : "La persona cambió el objetivo.",
      at,
      locale,
    },
  );
  return {
    memory: noted,
    brief: nextBrief,
    change: {
      unchanged: false,
      previousGoal,
      nextGoal: goal,
      version,
      kept,
      removed: removed.map((item) => item.text),
      added,
      keptConstraints: constraints.kept,
      removedConstraints: constraints.removed,
      addedConstraints: constraints.added,
      keptNonGoals: nonGoals.kept,
      keepsCode: true,
      destructiveApproved: options?.destructive === true,
    },
  };
}

function listSentence(prefix: string, items: string[]): string {
  const body = items.map((item) => item.replace(/[.;]+$/g, "")).join("; ");
  return `${prefix}: ${body}.`;
}

export function goalChangeSummary(change: GoalChange, locale: Locale): string {
  if (change.unchanged) return locale === "en" ? "The goal is the same." : "El objetivo es el mismo.";
  const parts: string[] = [];
  const stayed = [...change.kept, ...change.keptConstraints, ...change.keptNonGoals];
  if (stayed.length > 0) {
    parts.push(listSentence(locale === "en" ? "Still in place" : "Se queda", stayed));
  }
  if (change.added.length > 0) {
    parts.push(listSentence(locale === "en" ? "New" : "Se añade", change.added));
  }
  if (change.removed.length > 0) {
    parts.push(listSentence(locale === "en" ? "No longer part of the goal" : "Ya no entra", change.removed));
  }
  parts.push(
    change.destructiveApproved
      ? locale === "en"
        ? "You allowed bigger changes. Files stay until you name the ones to remove."
        : "Aceptaste cambios grandes. Los archivos se quedan hasta que indiques cuáles quitar."
      : locale === "en"
        ? "What is already done stays. Nothing is deleted."
        : "Lo que ya está hecho se queda. No borro nada.",
  );
  return parts.join(" ");
}

/** Drops named files only after an explicit approval. Otherwise the list is unchanged. */
export function filesAfterGoalChange<T extends { name?: string; path?: string }>(files: T[], approved: boolean, remove: string[]): T[] {
  if (!approved) return files.slice();
  const drop = new Set(remove.map((item) => item.trim()).filter(Boolean));
  if (drop.size === 0) return files.slice();
  return files.filter((file) => !drop.has(file.path ?? "") && !drop.has(file.name ?? ""));
}

export function answerBriefQuestion(
  brief: ProjectBrief,
  memory: ProjectMemory,
  questionId: string,
  answer: string,
  at: number,
  locale: Locale,
): { brief: ProjectBrief; memory: ProjectMemory } | null {
  const question = brief.questions.find((item) => item.id === questionId);
  const text = clean(answer, 400);
  if (!question || !text) return null;
  const criterion: AcceptanceCriterion = { id: stableId("c", text), text, status: "pending" };
  const known = new Set(brief.criteria.map((item) => item.id));
  const nextBrief: ProjectBrief = {
    ...brief,
    scope: [...brief.scope, text].slice(0, 8),
    criteria: known.has(criterion.id) ? brief.criteria : [...brief.criteria, criterion].slice(0, 8),
    questions: brief.questions.filter((item) => item.id !== questionId),
    updatedAt: at,
  };
  const nextMemory = recordUserConfirmation(syncMemoryCriteria(memory, nextBrief, locale), {
    summary: question.prompt,
    rationale: text,
    at,
    locale,
  });
  return { brief: nextBrief, memory: nextMemory };
}

export function questionCode(value: unknown): QuestionCode | null {
  if (value === "what_it_does" || value === "what_done_means") return value;
  return null;
}

function parseCriteria(value: unknown): AcceptanceCriterion[] {
  const brief = parseProjectBrief({ goal: "x", criteria: value, updatedAt: 0 });
  return brief?.criteria ?? [];
}

function parseDecisions(value: unknown): MemoryDecision[] {
  if (!Array.isArray(value)) return [];
  const decisions: MemoryDecision[] = [];
  for (const item of value) {
    if (!isRecord(item) || (item.kind !== "director" && item.kind !== "user" && item.kind !== "architecture")) continue;
    if (typeof item.summary !== "string" || !item.summary.trim()) continue;
    const summary = clean(item.summary, 240);
    decisions.push({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 80) : stableId("d", summary),
      kind: item.kind,
      summary,
      rationale: typeof item.rationale === "string" && item.rationale.trim() ? clean(item.rationale, 400) : summary,
      at: typeof item.at === "number" && Number.isFinite(item.at) ? item.at : 0,
      ...(typeof item.contradictionKey === "string" && item.contradictionKey.trim()
        ? { contradictionKey: item.contradictionKey.trim().slice(0, 200) }
        : {}),
      ...(typeof item.topic === "string" && item.topic.trim() ? { topic: clean(item.topic, 80) } : {}),
    });
    if (decisions.length >= 40) break;
  }
  return decisions;
}

function parseHistory(value: unknown, fallbackGoal: string): GoalRevision[] {
  if (!Array.isArray(value)) return fallbackGoal ? [{ version: 1, goal: fallbackGoal, at: 0 }] : [];
  const history: GoalRevision[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.goal !== "string" || !item.goal.trim()) continue;
    const version = typeof item.version === "number" && item.version >= 1 ? Math.floor(item.version) : history.length + 1;
    history.push({
      version,
      goal: clean(item.goal, 2_000),
      at: typeof item.at === "number" && Number.isFinite(item.at) ? item.at : 0,
    });
    if (history.length >= 30) break;
  }
  return history.length > 0 ? history : fallbackGoal ? [{ version: 1, goal: fallbackGoal, at: 0 }] : [];
}

export function parseProjectMemory(value: unknown): ProjectMemory | undefined {
  if (!isRecord(value)) return undefined;
  const originalGoal = typeof value.originalGoal === "string" ? clean(value.originalGoal, 2_000) : "";
  const currentGoal = typeof value.currentGoal === "string" ? clean(value.currentGoal, 2_000) : originalGoal;
  if (!originalGoal && !currentGoal) return undefined;
  const goal = originalGoal || currentGoal;
  const models = isRecord(value.models)
    ? {
        ...(typeof value.models.director === "string" && value.models.director.trim() ? { director: value.models.director.trim().slice(0, 120) } : {}),
        ...(typeof value.models.builder === "string" && value.models.builder.trim() ? { builder: value.models.builder.trim().slice(0, 120) } : {}),
      }
    : undefined;
  const memory: ProjectMemory = {
    originalGoal: goal,
    currentGoal: currentGoal || goal,
    goalHistory: parseHistory(value.goalHistory, goal),
    decisions: parseDecisions(value.decisions),
    constraints: Array.isArray(value.constraints) ? value.constraints.filter((item): item is string => typeof item === "string").map((item) => clean(item, 180)).slice(0, 8) : [],
    criteria: parseCriteria(value.criteria),
    retiredCriteria: parseCriteria(value.retiredCriteria),
    compactedSummary: typeof value.compactedSummary === "string" ? value.compactedSummary.slice(0, SUMMARY_LIMIT) : "",
    ...(models && (models.director || models.builder) ? { models } : {}),
    ...(typeof value.lastSwitchAt === "number" && Number.isFinite(value.lastSwitchAt) ? { lastSwitchAt: value.lastSwitchAt } : {}),
    updatedAt: typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  };
  if (!memory.compactedSummary) return compactMemory(memory);
  return memory;
}
