import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import { TIMELINE_MAX, appendTimeline, needsSpendConfirmation, stageChecklist, stageStep, type TimelineEvent } from "@/lib/orchestra-timeline";

describe("quién hizo qué", () => {
  it("keeps only moments where someone did something, without repeats", () => {
    let events: TimelineEvent[] = [];
    events = appendTimeline(events, { memberId: "director", state: "working", at: 1 });
    events = appendTimeline(events, { memberId: "director", state: "working", at: 2 });
    events = appendTimeline(events, { memberId: "w1", state: "waiting", at: 3 });
    events = appendTimeline(events, { memberId: "w1", state: "working", task: "Escribe el borrador", at: 4 });
    events = appendTimeline(events, { memberId: "w2", state: "reviewing", task: "Revisa el borrador", at: 5 });
    events = appendTimeline(events, { memberId: "w1", state: "done", at: 6 });
    events = appendTimeline(events, { memberId: "w1", state: "offline", at: 7 });
    expect(events.map((event) => event.memberId + ":" + event.state)).toEqual(["director:working", "w1:working", "w2:reviewing", "w1:done"]);
  });

  it("records a new task for the same member and state", () => {
    let events: TimelineEvent[] = [];
    events = appendTimeline(events, { memberId: "w1", state: "working", task: "A", at: 1 });
    events = appendTimeline(events, { memberId: "w1", state: "working", task: "B", at: 2 });
    expect(events).toHaveLength(2);
  });

  it("keeps the newest entries only", () => {
    let events: TimelineEvent[] = [];
    for (let index = 0; index < TIMELINE_MAX + 5; index += 1) events = appendTimeline(events, { memberId: "w1", state: "working", task: String(index), at: index });
    expect(events).toHaveLength(TIMELINE_MAX);
    expect(events.at(-1)?.task).toBe(String(TIMELINE_MAX + 4));
  });
});

describe("progress as a task list", () => {
  it("marks earlier stages done and the current one in progress", () => {
    expect(stageChecklist("build")).toEqual([
      { id: "plan", status: "done" },
      { id: "build", status: "active" },
      { id: "review", status: "pending" },
    ]);
    expect(stageChecklist(null).every((item) => item.status === "pending")).toBe(true);
    expect(stageChecklist("plan", true).every((item) => item.status === "done")).toBe(true);
  });

  it("says which step of three the strip is on", () => {
    expect(stageStep("review")).toEqual({ current: 3, total: 3 });
    expect(stageStep(null)).toBeNull();
    expect(translate("es", "orchestraStep", { current: 2, total: 3 })).toBe("paso 2 de 3");
    expect(translate("en", "orchestraStep", { current: 2, total: 3 })).toBe("step 2 of 3");
  });
});

describe("confirm before spending", () => {
  it("asks only when Batuta credits would be spent and the person did not opt out", () => {
    expect(needsSpendConfirmation({ estimateApplies: true, skip: false })).toBe(true);
    expect(needsSpendConfirmation({ estimateApplies: true, skip: true })).toBe(false);
    expect(needsSpendConfirmation({ estimateApplies: false, skip: false })).toBe(false);
    expect(translate("es", "confirmSpendBody", { amount: "~0,04 € – 0,10 €" })).toContain("~0,04 € – 0,10 €");
  });

  it("never mentions a trial or free credits in the new texts", () => {
    for (const key of ["confirmSpendTitle", "confirmSpendBody", "confirmSpendSkip", "timelineEmpty", "orchestraShowWho"] as const) {
      for (const locale of ["es", "en"] as const) expect(translate(locale, key).toLowerCase()).not.toMatch(/gratis|prueba gratuita|free|trial|regalo/);
    }
  });
});
