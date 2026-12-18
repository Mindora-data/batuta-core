import type { OrchestrationOutput } from "@/lib/orchestration";

/**
 * True when the Director saved files and no second model looked at them.
 * Only the finished runs count: a stop, an error or a plain answer saved nothing worth marking.
 */
export function isUncheckedResult(output: Pick<OrchestrationOutput, "stoppedReason" | "activities" | "reviewRounds">): boolean {
  if (output.stoppedReason !== "finish" && output.stoppedReason !== "step_limit") return false;
  const saved = output.activities.some((activity) => activity.kind === "write_file");
  return saved && !(output.reviewRounds && output.reviewRounds > 0);
}

/** The «0 of 2 checked» line only appears once something was actually done or checked. */
export function showsBriefProgress(progress: { executed: number; verified: number }): boolean {
  return progress.executed + progress.verified > 0;
}
