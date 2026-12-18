import type { MemberState } from "@/lib/orchestra";

/** One moment in a run: who changed to what, and on which task. */
export type TimelineEvent = { memberId: string; state: MemberState; task?: string; at: number };

/** Only moments where someone actually did something make the «quién hizo qué» list. */
const MEANINGFUL: MemberState[] = ["working", "reviewing", "done", "disagree"];

export const TIMELINE_MAX = 40;

/** Adds an event unless it repeats the member's last state and task. Keeps the newest {@link TIMELINE_MAX}. */
export function appendTimeline(events: TimelineEvent[], event: TimelineEvent): TimelineEvent[] {
  if (!MEANINGFUL.includes(event.state)) return events;
  const last = [...events].reverse().find((item) => item.memberId === event.memberId);
  if (last && last.state === event.state && (event.task === undefined || last.task === event.task)) return events;
  const next = [...events, event];
  return next.length > TIMELINE_MAX ? next.slice(next.length - TIMELINE_MAX) : next;
}

export type Stage = "plan" | "build" | "review";
export const STAGES: Stage[] = ["plan", "build", "review"];
export type StageStatus = "done" | "active" | "pending";

/** The run as a short task list: earlier stages are done, the current one is in progress. */
export function stageChecklist(current: Stage | null, finished = false): { id: Stage; status: StageStatus }[] {
  const index = current ? STAGES.indexOf(current) : -1;
  return STAGES.map((id, position) => ({
    id,
    status: finished || position < index ? "done" : position === index ? "active" : "pending",
  }));
}

/** «paso 2 de 3» for the strip while a run is going. */
export function stageStep(current: Stage | null): { current: number; total: number } | null {
  if (!current) return null;
  return { current: STAGES.indexOf(current) + 1, total: STAGES.length };
}

/** Ask before spending Batuta credits, unless the person chose not to be asked on this device. */
export function needsSpendConfirmation(input: { estimateApplies: boolean; skip: boolean }): boolean {
  return input.estimateApplies && !input.skip;
}

export const SKIP_SPEND_CONFIRM_KEY = "batuta:skip-spend-confirm:v1";
