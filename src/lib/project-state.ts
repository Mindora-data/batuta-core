import { parseProjectBrief, type ProjectBrief } from "@/lib/project-brief";
import { parseProjectMemory, type ProjectMemory } from "@/lib/project-memory";

export type ActiveRunRef = {
  runId: string;
  phase: "plan" | "verify";
  goal: string;
};

export type ProjectStateSnapshot = {
  brief?: ProjectBrief;
  memory?: ProjectMemory;
  activeRun?: ActiveRunRef;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseActiveRun(value: unknown): ActiveRunRef | undefined {
  if (!isRecord(value)) return undefined;
  const runId = typeof value.runId === "string" ? value.runId.trim() : "";
  if (!UUID.test(runId)) return undefined;
  const phase = value.phase === "verify" ? "verify" : value.phase === "plan" ? "plan" : null;
  if (!phase) return undefined;
  const goal = typeof value.goal === "string" ? value.goal.trim().slice(0, 20_000) : "";
  if (!goal) return undefined;
  return { runId, phase, goal };
}

export function projectSnapshot(input: { brief?: ProjectBrief; memory?: ProjectMemory; activeRun?: ActiveRunRef }): ProjectStateSnapshot {
  const brief = input.brief ? parseProjectBrief(input.brief) : undefined;
  const memory = input.memory ? parseProjectMemory(input.memory) : undefined;
  const activeRun = parseActiveRun(input.activeRun);
  return {
    ...(brief ? { brief } : {}),
    ...(memory ? { memory } : {}),
    ...(activeRun ? { activeRun } : {}),
  };
}

export function readProjectSnapshot(teamConfig: unknown, column: unknown): ProjectStateSnapshot {
  const team = isRecord(teamConfig) ? teamConfig : {};
  const fromColumn = isRecord(column) ? column : {};
  const fromTeam = isRecord(team.projectState) ? team.projectState : {};
  const brief = parseProjectBrief(fromColumn.brief) ?? parseProjectBrief(fromTeam.brief);
  const memory = parseProjectMemory(fromColumn.memory) ?? parseProjectMemory(fromTeam.memory);
  const activeRun = parseActiveRun(fromColumn.activeRun) ?? parseActiveRun(fromTeam.activeRun);
  return {
    ...(brief ? { brief } : {}),
    ...(memory ? { memory } : {}),
    ...(activeRun ? { activeRun } : {}),
  };
}

export function projectStateColumnValue(teamConfig: Record<string, unknown>): ProjectStateSnapshot {
  return readProjectSnapshot(teamConfig, teamConfig.projectState);
}

/** True when PostgREST or Postgres says `projects.project_state` is not there yet. */
export function isMissingProjectStateColumn(error: unknown): boolean {
  return missingOptional(error, "project_state");
}

export function isMissingCheckpointTable(error: unknown): boolean {
  return missingOptional(error, "run_checkpoints");
}

export function isMissingApprovalsTable(error: unknown): boolean {
  return missingOptional(error, "critical_approvals");
}

function missingOptional(error: unknown, name: string): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { message?: unknown; code?: unknown; details?: unknown };
  const blob = `${typeof record.code === "string" ? record.code : ""} ${typeof record.message === "string" ? record.message : ""} ${typeof record.details === "string" ? record.details : ""}`.toLowerCase();
  if (!blob.includes(name.toLowerCase())) return false;
  return (
    blob.includes("42703") ||
    blob.includes("42p01") ||
    blob.includes("pgrst204") ||
    blob.includes("pgrst205") ||
    blob.includes("schema cache") ||
    blob.includes("column") ||
    blob.includes("could not find") ||
    blob.includes("does not exist")
  );
}
