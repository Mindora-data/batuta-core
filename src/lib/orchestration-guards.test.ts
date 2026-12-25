import { describe, expect, it } from "vitest";
import { buildLeaderSystem, buildReviewerSystem, claimsUnsavedEdit, runOrchestration } from "@/lib/orchestration";
import { reviewPrompt } from "@/lib/review-limits";
import type { ModelCaller, ProjectFile, Worker } from "@/lib/types";

const leader = { provider: "ollama", model: "qwen3.5:4b", instructions: "" };
const specialist: Worker = { id: "w1", name: "Gemma", provider: "ollama", model: "gemma4:e4b", role: "Analyses files.", enabled: true };
const reviewer: Worker = { id: "r1", name: "Gemma reviewer", provider: "ollama", model: "gemma4:e4b", role: "Checks facts.", enabled: true };

const files: ProjectFile[] = [
  { id: "a", name: "contract.md", content: "Price cap: 48.00 EUR.", updatedAt: 1, versions: [] },
  { id: "b", name: "quote.csv", content: "price,57.50", updatedAt: 1, versions: [] },
];

const citedAnswer = "Findings:\n- contract.md sets the cap at 48.00 EUR.\n- quote.csv lists 57.50, above the cap.";

describe("orchestration guards for multi-file audits", () => {
  it("asks the Specialist for an independent cross-check before the Director answers when there are several files", async () => {
    const order: string[] = [];
    let directorSawAnalysis = false;
    const callModel: ModelCaller = async ({ role, worker, messages }) => {
      if (role === "worker" && worker?.id === "w1") {
        order.push("specialist");
        return { text: "- quote.csv: 57.50 exceeds the 48.00 cap in contract.md.", toolCalls: [] };
      }
      if (role === "worker") {
        order.push("reviewer");
        return { text: "OK", toolCalls: [] };
      }
      order.push("director");
      directorSawAnalysis = messages.some((m) => m.role === "user" && m.content.includes("Independent analysis from Gemma"));
      return { text: citedAnswer, toolCalls: [] };
    };
    const result = await runOrchestration({
      userMessage: "Audit the files and list contradictions",
      files,
      leader,
      workers: [specialist],
      reviewer,
      reviewWithSecondModel: true,
      locale: "en",
      callModel,
    });
    expect(order[0]).toBe("specialist");
    expect(directorSawAnalysis).toBe(true);
    expect(result.activities.some((a) => a.kind === "delegate")).toBe(true);
    expect(result.message).toBe(citedAnswer);
  });

  it("does not add a Specialist pass for a single file", async () => {
    let specialistCalls = 0;
    const callModel: ModelCaller = async ({ role, worker }) => {
      if (role === "worker" && worker?.id === "w1") specialistCalls += 1;
      if (role === "worker") return { text: "OK", toolCalls: [] };
      return { text: "Summary:\n- contract.md cap is 48.00 EUR.\n- Checked 2 clauses.", toolCalls: [] };
    };
    await runOrchestration({
      userMessage: "Summarize contract.md",
      files: [files[0]],
      leader,
      workers: [specialist],
      reviewer,
      reviewWithSecondModel: true,
      locale: "en",
      callModel,
    });
    expect(specialistCalls).toBe(0);
  });

  it("restates a substantive answer that cites none of the project files", async () => {
    const callModel: ModelCaller = async ({ role, messages }) => {
      if (role === "worker") return { text: "OK", toolCalls: [] };
      const repair = messages.some((m) => m.role === "user" && m.content.includes("does not cite any project file"));
      if (repair) return { text: citedAnswer, toolCalls: [] };
      return { text: "Findings:\n- The cap is 48.00 EUR.\n- The quote lists 57.50, above the cap.", toolCalls: [] };
    };
    const result = await runOrchestration({
      userMessage: "Audit the files",
      files,
      leader,
      workers: [],
      reviewWithSecondModel: false,
      locale: "en",
      callModel,
    });
    expect(result.message).toBe(citedAnswer);
  });

  it("rewrites an answer that claims a file was corrected when nothing was written", async () => {
    const claimed = "The abstract has been corrected to align with the data:\n1. Sample size updated to n = 92.\n2. p = 0.21 noted.";
    const fixed = "Findings:\n- manuscript_abstract.md says all participants completed, but methods say n = 92.\n- The table gives p = 0.21.\nProposed fix: correct the abstract.";
    const callModel: ModelCaller = async ({ role, messages }) => {
      if (role === "worker") return { text: "OK", toolCalls: [] };
      const repair = messages.some((m) => m.role === "user" && m.content.includes("no file was saved"));
      if (repair) return { text: fixed, toolCalls: [] };
      return { text: claimed, toolCalls: [] };
    };
    const result = await runOrchestration({
      userMessage: "Review the abstract",
      files: [...files, { id: "c", name: "manuscript_abstract.md", content: "All completed.", updatedAt: 1, versions: [] }],
      leader,
      workers: [],
      reviewWithSecondModel: false,
      locale: "en",
      callModel,
    });
    expect(result.message).toBe(fixed);
    expect(claimsUnsavedEdit(result.message)).toBe(false);
  });

  it("detects false edit claims in English and Spanish without flagging proposed fixes", () => {
    expect(claimsUnsavedEdit("The abstract has been corrected to align with the data.")).toBe(true);
    expect(claimsUnsavedEdit("El resumen se ha corregido.")).toBe(true);
    expect(claimsUnsavedEdit("Proposed fix: correct the abstract so it reports n = 92.")).toBe(false);
    expect(claimsUnsavedEdit("The quote should be corrected before approval.")).toBe(false);
  });

  it("does not label a completed answer as cut off because an earlier step was truncated", async () => {
    let turn = 0;
    const callModel: ModelCaller = async ({ role }) => {
      if (role === "worker") return { text: "OK", toolCalls: [] };
      turn += 1;
      if (turn === 1) return { text: "Partial draft", toolCalls: [], truncated: true };
      if (turn <= 3) return { text: " continued", toolCalls: [], truncated: turn === 2 };
      return { text: citedAnswer, toolCalls: [] };
    };
    const result = await runOrchestration({
      userMessage: "Audit the files",
      files,
      leader,
      workers: [],
      reviewWithSecondModel: false,
      locale: "en",
      callModel,
    });
    expect(result.message).not.toContain("length limit");
  });

  it("tells the Director and Reviewer to keep file names and not claim unsaved edits", () => {
    expect(buildLeaderSystem(leader, [specialist], "en")).toContain("Never say that a file was corrected");
    expect(buildLeaderSystem(leader, [specialist], "es")).toContain("Nunca digas que un archivo se ha corregido");
    expect(buildReviewerSystem(reviewer, "en")).toContain("cites none of the project files");
    expect(reviewPrompt("en", "Audit", "### a.md")).toContain("cites none of them by exact file name");
    expect(reviewPrompt("es", "Audita", "### a.md")).toContain("no cite ninguno por su nombre exacto");
  });
});
