import type { Locale } from "@/lib/i18n";

/** Pending: not done. Executed: the task ran. Verified: a check confirmed the goal. */
export type CriterionStatus = "pending" | "executed" | "verified";

export type AcceptanceCriterion = {
  id: string;
  text: string;
  status: CriterionStatus;
  evidence?: string;
};

export type QuestionCode = "what_it_does" | "what_done_means";

export type ClarifyingQuestion = {
  id: string;
  code: QuestionCode;
  prompt: string;
};

/** What Batuta understood. Readable without knowing how the models work. */
export type ProjectBrief = {
  goal: string;
  scope: string[];
  nonGoals: string[];
  constraints: string[];
  criteria: AcceptanceCriterion[];
  questions: ClarifyingQuestion[];
  updatedAt: number;
  /** Set when a model claimed success without a real check. */
  notice?: "false_success" | "needs_director";
};

const GENERIC_APP =
  /^(?:please\s+|por favor\s+)?(?:haz|hacer|crea|crear|make|build|create)\s+(?:me\s+)?(?:una?\s+|an?\s+)?(?:app|aplicaci[oó]n|proyecto|project|web|p[aá]gina|pagina|sitio|site|landing)\.?$/i;
const VAGUE_FIX =
  /^(?:please\s+|por favor\s+)?(?:mej[oó]ralo|mejora esto|improve it|make it better|make this better|arregla esto|fix it|fix this|hazlo mejor)\.?$/i;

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

function clauses(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!;])\s+/)
    .map((part) => part.replace(/^[•\-*\d.)\s]+/, "").trim())
    .filter((part) => part.length > 0)
    .slice(0, 12);
}

function kindOf(clause: string): "nongoal" | "constraint" | "scope" {
  const text = clause.trim();
  if (/^(no |sin |nunca |don't |do not |without |not |fuera de alcance|out of scope)\b/i.test(text)) return "nongoal";
  if (/\b(no incluye|sin incluir|out of scope|non-goal)\b/i.test(text)) return "nongoal";
  if (/^(debe |deben |must |only |solo |únicamente |unicamente |límite |limite |limit |máximo |maximo |maximum |usando solo|using only)\b/i.test(text)) {
    return "constraint";
  }
  if (/\b(restricci[oó]n|constraint|tiene que |it has to |has to )\b/i.test(text)) return "constraint";
  return "scope";
}

function splitIncluded(clause: string): string[] | null {
  const match = /^(.*)\b(?:con|with|incluye|including)\s+(.+)$/i.exec(clause.replace(/\.+$/, "").trim());
  if (!match) return null;
  const parts = (match[2] ?? "")
    .split(/\s+(?:y|and)\s+/i)
    .map((part) => clean(part, 120).replace(/\.+$/, ""))
    .filter((part) => part.length > 2);
  if (parts.length < 2) return null;
  return parts.slice(0, 8);
}

function questionFor(goal: string, locale: Locale): ClarifyingQuestion | null {
  const text = clean(goal, 200);
  if (GENERIC_APP.test(text)) {
    return {
      id: "q_what_it_does",
      code: "what_it_does",
      prompt: locale === "en" ? "What should a person be able to do with it?" : "¿Qué tiene que poder hacer alguien al usarla?",
    };
  }
  if (VAGUE_FIX.test(text)) {
    return {
      id: "q_what_done_means",
      code: "what_done_means",
      prompt: locale === "en" ? "How will we know it is done?" : "¿Cómo sabremos que ya está bien?",
    };
  }
  return null;
}

function unique(items: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const text = clean(item);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

export function createProjectBrief(input: { goal: string; instructions?: string; at: number; locale: Locale }): ProjectBrief {
  const goal = clean(input.goal, 2_000);
  const extra = clean(input.instructions ?? "", 2_000);
  const source = [goal, extra && extra.toLowerCase() !== goal.toLowerCase() ? extra : ""].filter(Boolean).join("\n");
  const scope: string[] = [];
  const nonGoals: string[] = [];
  const constraints: string[] = [];
  for (const clause of clauses(source)) {
    const kind = kindOf(clause);
    if (kind === "nongoal") {
      nonGoals.push(clean(clause, 180));
      continue;
    }
    if (kind === "constraint") {
      constraints.push(clean(clause, 180));
      continue;
    }
    const parts = splitIncluded(clause);
    if (parts) scope.push(...parts);
    else scope.push(clean(clause, 180));
  }
  const scopeItems = unique(scope, 8);
  const usableScope = scopeItems.length > 0 ? scopeItems : goal ? [goal.slice(0, 180)] : [];
  const criteria: AcceptanceCriterion[] = usableScope.map((text) => ({
    id: stableId("c", text),
    text,
    status: "pending",
  }));
  const question = goal ? questionFor(goal, input.locale) : null;
  return {
    goal,
    scope: usableScope,
    nonGoals: unique(nonGoals, 6),
    constraints: unique(constraints, 6),
    criteria,
    questions: question ? [question] : [],
    updatedAt: input.at,
  };
}

export function briefProgress(brief: ProjectBrief): { total: number; pending: number; executed: number; verified: number } {
  const progress = { total: brief.criteria.length, pending: 0, executed: 0, verified: 0 };
  for (const criterion of brief.criteria) {
    progress[criterion.status] += 1;
  }
  return progress;
}

/**
 * A check can mark a criterion verified. Writing the task only marks it executed.
 * Verified cannot be claimed from pending through this helper: that jump needs a real check.
 */
export function markCriterion(brief: ProjectBrief, id: string, status: Exclude<CriterionStatus, "pending">, evidence?: string): ProjectBrief {
  const note = evidence?.trim().slice(0, 240) ?? "";
  return {
    ...brief,
    criteria: brief.criteria.map((item) => {
      if (item.id !== id) return item;
      if (status === "verified") {
        if (item.status !== "executed" || !note) return item;
        return { ...item, status, evidence: note };
      }
      if (item.status === "verified") return item;
      return { ...item, status: "executed", ...(note ? { evidence: note } : {}) };
    }),
  };
}

export type RunEvidenceInput = {
  wrote: boolean;
  verified: boolean;
  evidence?: string;
  /** A real command finished. Verified needs this to be 0 together with output. */
  exitCode?: number;
  /** Stdout or stderr from that command. Empty is not a check. */
  output?: string;
  userVerified?: boolean;
  /** The model said it was done. Without objective evidence this stays unchecked. */
  claimedComplete?: boolean;
};

function objectivePass(input: RunEvidenceInput): boolean {
  if (input.userVerified === true) return true;
  const output = input.output?.trim() ?? "";
  return input.exitCode === 0 && output.length > 0;
}

/** Files written → executed. Verified only with a real check or the person. A claim alone stays unchecked. */
export function applyRunEvidence(brief: ProjectBrief, input: RunEvidenceInput, at: number): ProjectBrief {
  const objective = objectivePass(input);
  const mayVerify = input.verified === true && objective;
  const claimed = input.claimedComplete === true || (input.verified === true && !objective);
  if (!input.wrote && !mayVerify && !claimed) return brief;
  const note = (input.evidence?.trim() || input.output?.trim() || "").slice(0, 240);
  const { notice: _previous, ...rest } = brief;
  return {
    ...rest,
    updatedAt: at,
    ...(claimed && !mayVerify ? { notice: "false_success" as const } : {}),
    criteria: brief.criteria.map((item) => {
      if (mayVerify) {
        if (item.status === "verified") return item;
        return { ...item, status: "verified", ...(note ? { evidence: note } : item.evidence ? { evidence: item.evidence } : {}) };
      }
      if (item.status === "pending" && (input.wrote || claimed)) return { ...item, status: "executed", ...(note ? { evidence: note } : {}) };
      return item;
    }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asStatus(value: unknown): CriterionStatus | null {
  if (value === "pending" || value === "executed" || value === "verified") return value;
  return null;
}

export function parseProjectBrief(value: unknown): ProjectBrief | undefined {
  if (!isRecord(value) || typeof value.goal !== "string" || !value.goal.trim()) return undefined;
  const criteria: AcceptanceCriterion[] = [];
  if (Array.isArray(value.criteria)) {
    for (const item of value.criteria) {
      if (!isRecord(item) || typeof item.text !== "string" || !item.text.trim()) continue;
      const status = asStatus(item.status) ?? "pending";
      const text = clean(item.text, 180);
      criteria.push({
        id: typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 80) : stableId("c", text),
        text,
        status,
        ...(typeof item.evidence === "string" && item.evidence.trim() ? { evidence: clean(item.evidence, 240) } : {}),
      });
      if (criteria.length >= 8) break;
    }
  }
  const questions: ClarifyingQuestion[] = [];
  if (Array.isArray(value.questions)) {
    for (const item of value.questions) {
      if (!isRecord(item) || (item.code !== "what_it_does" && item.code !== "what_done_means")) continue;
      if (typeof item.prompt !== "string" || !item.prompt.trim()) continue;
      questions.push({
        id: typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 80) : `q_${item.code}`,
        code: item.code,
        prompt: clean(item.prompt, 200),
      });
      if (questions.length >= 2) break;
    }
  }
  const strings = (input: unknown, max: number) => {
    if (!Array.isArray(input)) return [];
    return unique(
      input.filter((item): item is string => typeof item === "string"),
      max,
    );
  };
  return {
    goal: clean(value.goal, 2_000),
    scope: strings(value.scope, 8),
    nonGoals: strings(value.nonGoals, 6),
    constraints: strings(value.constraints, 6),
    criteria,
    questions,
    updatedAt: typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
    ...(value.notice === "false_success" || value.notice === "needs_director" ? { notice: value.notice } : {}),
  };
}
