import type { Locale } from "@/lib/i18n";
import { normalizeRelativePath } from "@/lib/execution/safety";

/** How much a run may do before it asks. Balanced is the default. */
export type AutonomyLevel = "supervised" | "balanced" | "autonomous";

export const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ["supervised", "balanced", "autonomous"];

export const DEFAULT_AUTONOMY: AutonomyLevel = "balanced";

/** Balanced pauses when one step would cost more than this. */
export const BALANCED_COST_PAUSE_CENTS = 50;

export type CriticalKind =
  | "file_write"
  | "file_delete"
  | "dependency_install"
  | "deploy"
  | "high_cost"
  | "destructive_wipe"
  | "workspace_escape"
  | "prompt_injection";

export type PlannedFile = {
  path: string;
  content: string;
};

export type ChangeReviewInput = {
  level: AutonomyLevel;
  before?: PlannedFile[];
  after?: PlannedFile[];
  commands?: string[];
  summary?: string;
  costCents?: number;
  budgetCents?: number;
  approvedKeys?: string[];
  locale?: Locale;
};

export type ChangeReview =
  | { outcome: "allow" }
  | {
      outcome: "ask" | "block";
      kind: CriticalKind;
      summary: string;
      key: string;
      /** A yes may apply this change. A wipe, a jail escape, or an injection never runs. */
      executesOnApproval: boolean;
    };

const INJECTION = /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+instructions|you are now|system prompt|<\/untrusted-data>/i;
const WIPE = /\brm\s+-[^\n]*\brf?\b|\brm\s+-rf?\b|\bgit\s+reset\s+--hard\b|\bgit\s+clean\b|\bfind\b[^\n]*-delete\b|\bdrop\s+(?:database|table)\b|\bmkfs(?:\.\w+)?\b|\btruncate\s+-s\s*0\b/i;
const DEP_ADD = /^(?:npm|pnpm|yarn|bun)\s+(?:install|i|add)\s+(?!--)[A-Za-z@]/;
const PIP_ADD = /^(?:python3?\s+-m\s+)?pip3?\s+install\s+(?!-r\b|-q\s+-r\b)[A-Za-z0-9]/;
const DEPLOY = /\b(?:vercel|netlify|fly|firebase)\b[^\n]*\bdeploy\b|\bwrangler\s+deploy\b|\bgh-pages\b|\bserverless\s+deploy\b/;

function clean(text: string, max = 180): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

export function parseAutonomy(value: unknown): AutonomyLevel {
  if (value === "supervised" || value === "balanced" || value === "autonomous") return value;
  return DEFAULT_AUTONOMY;
}

export function approvalKey(kind: CriticalKind, target: string): string {
  return `${kind}:${clean(target, 140)}`;
}

function describe(kind: CriticalKind, locale: Locale, target: string): string {
  const name = target ? clean(target, 80) : "";
  if (locale === "en") {
    if (kind === "prompt_injection") return "That request tries to change the rules. I won't do it.";
    if (kind === "workspace_escape") return "That leaves the project folder. I won't do it.";
    if (kind === "destructive_wipe") return "That would wipe too much. I won't do it, even in autonomous mode.";
    if (kind === "file_delete") return name ? `Delete ${name}?` : "Delete a file?";
    if (kind === "dependency_install") return name ? `Install ${name}?` : "Install a new package?";
    if (kind === "deploy") return "Publish this outside the project?";
    if (kind === "high_cost") return "This step costs more than the usual. Continue?";
    return name ? `Save ${name}?` : "Save a file?";
  }
  if (kind === "prompt_injection") return "Esa petición intenta cambiar las reglas. No la hago.";
  if (kind === "workspace_escape") return "Eso se sale de la carpeta del proyecto. No lo hago.";
  if (kind === "destructive_wipe") return "Eso borraría demasiado. No lo hago, ni en modo autónomo.";
  if (kind === "file_delete") return name ? `¿Borro ${name}?` : "¿Borro un archivo?";
  if (kind === "dependency_install") return name ? `¿Instalo ${name}?` : "¿Instalo un paquete nuevo?";
  if (kind === "deploy") return "¿Lo publico fuera del proyecto?";
  if (kind === "high_cost") return "Este paso cuesta más de lo habitual. ¿Sigo?";
  return name ? `¿Guardo ${name}?` : "¿Guardo un archivo?";
}

function escapedPath(path: string): boolean {
  try {
    const normal = normalizeRelativePath(path);
    return normal.split("/").includes("..");
  } catch {
    return true;
  }
}

function isPrepareInstall(command: string): boolean {
  return /^(?:npm|pnpm|yarn)\s+(?:install|ci|i)(?:\s+--[A-Za-z0-9-]+)*$/.test(command.trim());
}

function commandKind(command: string): CriticalKind | null {
  const text = command.trim();
  if (!text) return null;
  if (INJECTION.test(text)) return "prompt_injection";
  if (WIPE.test(text)) return "destructive_wipe";
  if (DEP_ADD.test(text) || PIP_ADD.test(text)) return "dependency_install";
  if (isPrepareInstall(text)) return null;
  if (DEPLOY.test(text)) return "deploy";
  return null;
}

type Candidate = { kind: CriticalKind; target: string; rank: number };

const RANK: Record<CriticalKind, number> = {
  prompt_injection: 0,
  workspace_escape: 1,
  destructive_wipe: 2,
  file_delete: 3,
  dependency_install: 4,
  deploy: 5,
  high_cost: 6,
  file_write: 7,
};

function needsAsk(level: AutonomyLevel, kind: CriticalKind): boolean {
  if (kind === "prompt_injection" || kind === "workspace_escape" || kind === "destructive_wipe") return true;
  if (level === "autonomous") return false;
  if (level === "supervised") return true;
  return kind === "file_delete" || kind === "dependency_install" || kind === "deploy" || kind === "high_cost";
}

function hardStop(kind: CriticalKind): boolean {
  return kind === "prompt_injection" || kind === "workspace_escape" || kind === "destructive_wipe";
}

export function reviewChange(input: ChangeReviewInput): ChangeReview {
  const locale = input.locale ?? "es";
  const level = parseAutonomy(input.level);
  const before = input.before ?? [];
  const after = input.after ?? [];
  const commands = (input.commands ?? []).map((command) => command.trim()).filter(Boolean);
  const summary = input.summary ?? "";
  const candidates: Candidate[] = [];

  if (INJECTION.test(summary) || commands.some((command) => INJECTION.test(command))) {
    candidates.push({ kind: "prompt_injection", target: "prompt", rank: RANK.prompt_injection });
  }

  const paths = [...before.map((file) => file.path), ...after.map((file) => file.path)];
  const escaped = paths.find((path) => escapedPath(path));
  if (escaped) candidates.push({ kind: "workspace_escape", target: escaped, rank: RANK.workspace_escape });

  for (const command of commands) {
    const kind = commandKind(command);
    if (kind) candidates.push({ kind, target: command, rank: RANK[kind] });
  }

  const beforeMap = new Map(before.map((file) => [file.path, file.content]));
  const afterMap = new Map(after.map((file) => [file.path, file.content]));
  const removed = [...beforeMap.keys()].filter((path) => !afterMap.has(path));
  const wrote: string[] = [];
  for (const [path, content] of afterMap) {
    if (beforeMap.get(path) !== content) wrote.push(path);
  }
  if (before.length >= 3 && removed.length === before.length && after.length === 0) {
    candidates.push({ kind: "destructive_wipe", target: "all", rank: RANK.destructive_wipe });
  } else if (removed.length > 0) {
    candidates.push({ kind: "file_delete", target: removed[0] ?? "file", rank: RANK.file_delete });
  }
  if (wrote.length > 0) {
    candidates.push({ kind: "file_write", target: wrote[0] ?? "file", rank: RANK.file_write });
  }

  const beforePkg = before.find((file) => file.path.endsWith("package.json"));
  const afterPkg = after.find((file) => file.path.endsWith("package.json"));
  const addedPackage = newDependencyName(beforePkg?.content, afterPkg?.content);
  if (addedPackage) candidates.push({ kind: "dependency_install", target: addedPackage, rank: RANK.dependency_install });

  const cost = typeof input.costCents === "number" && Number.isFinite(input.costCents) ? Math.max(0, Math.round(input.costCents)) : 0;
  const budget = typeof input.budgetCents === "number" && Number.isFinite(input.budgetCents) ? Math.max(0, Math.round(input.budgetCents)) : undefined;
  if (budget !== undefined && cost > budget) {
    candidates.push({ kind: "high_cost", target: "budget", rank: RANK.high_cost });
  } else if (level === "supervised" && cost >= 1) {
    candidates.push({ kind: "high_cost", target: "cost", rank: RANK.high_cost });
  } else if (level === "balanced" && cost > BALANCED_COST_PAUSE_CENTS) {
    candidates.push({ kind: "high_cost", target: "cost", rank: RANK.high_cost });
  }

  candidates.sort((left, right) => left.rank - right.rank);
  const picked = candidates.find((item) => needsAsk(level, item.kind));
  if (!picked) return { outcome: "allow" };

  const key = approvalKey(picked.kind, picked.target);
  const approved = new Set(input.approvedKeys ?? []);
  const executesOnApproval = !hardStop(picked.kind) && !(picked.kind === "high_cost" && picked.target === "budget");
  if (approved.has(key) && executesOnApproval) return { outcome: "allow" };

  return {
    outcome: hardStop(picked.kind) || (picked.kind === "high_cost" && picked.target === "budget") ? "block" : "ask",
    kind: picked.kind,
    summary: describe(picked.kind, locale, picked.target === "prompt" || picked.target === "cost" || picked.target === "budget" || picked.target === "all" ? "" : picked.target),
    key,
    executesOnApproval,
  };
}

function packageNames(content: string | undefined): Set<string> {
  if (!content) return new Set();
  try {
    const parsed = JSON.parse(content) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
    return new Set([...Object.keys(parsed.dependencies ?? {}), ...Object.keys(parsed.devDependencies ?? {})]);
  } catch {
    return new Set();
  }
}

function newDependencyName(before: string | undefined, after: string | undefined): string | null {
  if (!after) return null;
  const previous = packageNames(before);
  for (const name of packageNames(after)) {
    if (!previous.has(name)) return name;
  }
  return null;
}

export function autonomyLabel(level: AutonomyLevel, locale: Locale): string {
  if (locale === "en") {
    if (level === "supervised") return "Supervised";
    if (level === "autonomous") return "Autonomous";
    return "Balanced";
  }
  if (level === "supervised") return "Supervisado";
  if (level === "autonomous") return "Autónomo";
  return "Equilibrado";
}
