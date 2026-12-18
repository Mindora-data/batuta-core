import type { ExecutionSettings, ExecutionTarget } from "@/lib/execution/types";
import { parseAutonomy } from "@/lib/autonomy";
import { clampIterations, sanitizeCommand } from "@/lib/execution/safety";

export function defaultExecutionSettings(): ExecutionSettings {
  return {
    target: "chat-only",
    maxIterations: 5,
    verifyCommand: "npm test",
    autonomous: false,
    autonomy: "balanced",
  };
}

function isTarget(value: unknown): value is ExecutionTarget {
  return value === "chat-only" || value === "vercel-sandbox" || value === "local-mac";
}

export function normalizeExecutionSettings(value: unknown): ExecutionSettings {
  const base = defaultExecutionSettings();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const record = value as Record<string, unknown>;
  const target = isTarget(record.target) ? record.target : base.target;
  const verifyCommand = sanitizeCommand(record.verifyCommand) ?? base.verifyCommand;
  const runnerId = typeof record.runnerId === "string" && record.runnerId.trim() ? record.runnerId.trim().slice(0, 80) : undefined;
  let budgetCapUsd: number | undefined;
  if (typeof record.budgetCapUsd === "number" && Number.isFinite(record.budgetCapUsd) && record.budgetCapUsd >= 0) {
    budgetCapUsd = Math.round(record.budgetCapUsd * 10_000) / 10_000;
  }
  return {
    target,
    maxIterations: clampIterations(record.maxIterations),
    verifyCommand,
    autonomous: record.autonomous === true && target !== "chat-only",
    autonomy: parseAutonomy(record.autonomy),
    ...(runnerId ? { runnerId } : {}),
    ...(budgetCapUsd !== undefined ? { budgetCapUsd } : {}),
    ...(record.checkScope === "targeted" ? { checkScope: "targeted" as const } : {}),
  };
}

export type ExecutionPatch = Partial<Pick<ExecutionSettings, "target" | "maxIterations" | "verifyCommand" | "autonomous" | "autonomy">> & {
  runnerId?: string | null;
  budgetCapUsd?: number | null;
  checkScope?: "full" | "targeted";
};

export function applyExecutionPatch(current: unknown, patch: ExecutionPatch): ExecutionSettings {
  const base = normalizeExecutionSettings(current);
  const next: Record<string, unknown> = { ...base, ...patch };
  if (patch.runnerId === null) delete next.runnerId;
  if (patch.budgetCapUsd === null) delete next.budgetCapUsd;
  if (patch.checkScope === "full") delete next.checkScope;
  return normalizeExecutionSettings(next);
}
