import { describe, expect, it } from "vitest";
import { buildLeaderSystem, buildReviewerSystem, runOrchestration } from "@/lib/orchestration";
import { isVerifiableAnswer, parseReviewAnswer, reviewPrompt } from "@/lib/review-limits";
import type { ModelCaller, ProjectFile, ToolCall, Worker } from "@/lib/types";

const leader = { provider: "ollama", model: "qwen3.5:4b", instructions: "" };
const workerA: Worker = { id: "w1", name: "Gemma · Analyst", provider: "ollama", model: "gemma4:e4b", role: "Analyzes files.", enabled: true };
const workerB: Worker = { id: "w2", name: "Qwen · Writer", provider: "ollama", model: "qwen3.5:9b", role: "Writes briefs.", enabled: true };
const reviewer: Worker = { id: "r1", name: "Gemma · Reviewer", provider: "ollama", model: "gemma4:e4b", role: "Checks facts.", enabled: true };

function tool(name: string, args: ToolCall["arguments"] = {}, id = name) {
  return { text: "", toolCalls: [{ id, name, arguments: args }] };
}

describe("tuned Director & review helpers", () => {
  it("classifies verifiable chat deliverables vs short prose accurately", () => {
    expect(isVerifiableAnswer("Done.")).toBe(false);
    expect(isVerifiableAnswer("¡Hola! ¿En qué te ayudo?")).toBe(false);
    expect(isVerifiableAnswer("| Item | Amount |\n| --- | --- |\n| Venue | €6,500 |")).toBe(true);
    expect(isVerifiableAnswer("## Decisions\n- Go with 40 kW\n\n## Risks\n- 6 week slip")).toBe(true);
    expect(isVerifiableAnswer("Contradictions:\n- Loan period: 14 vs 30 days\n- Upload: 10 MB vs 25 MB")).toBe(true);
    expect(isVerifiableAnswer("```ts\nexport const x = 1;\n```")).toBe(true);
  });

  it("parses small-model review approvals with thinking tags or prefixes", () => {
    expect(parseReviewAnswer("<think>Checking all numbers...</think>\nOK")).toEqual({ status: "ok" });
    expect(parseReviewAnswer("Verdict: OK")).toEqual({ status: "ok" });
    expect(parseReviewAnswer("Resultado: Cumple.")).toEqual({ status: "ok" });
    const faults = parseReviewAnswer("<think>Missing date</think>\n- Missing deadline 2026-05-15");
    expect(faults.status).toBe("faults");
  });

  it("includes Proposed answer in reviewPrompt when provided", () => {
    const promptEn = reviewPrompt("en", "Summarize budget", "### budget.md\n...", "| Item | €14,500 |");
    expect(promptEn).toContain("Proposed answer:");
    expect(promptEn).toContain("€14,500");

    const promptEs = reviewPrompt("es", "Resume presupuesto", "### budget.md\n...", "| Concepto | 14.500 € |");
    expect(promptEs).toContain("Respuesta propuesta:");
    expect(promptEs).toContain("14.500 €");
  });

  it("builds dedicated reviewer system prompt without worker file-rewrite conflicts", () => {
    const sys = buildReviewerSystem(reviewer, "en");
    expect(sys).toContain("independent factual reviewer");
    expect(sys).not.toContain("return the COMPLETE file");
  });

  it("instructs Director to deliver full content directly in finish and avoid overwriting input files", () => {
    const sysEn = buildLeaderSystem(leader, [workerA], "en");
    expect(sysEn).toContain("never overwrite a source input file");
    expect(sysEn).toContain("rather than a meta-summary");
    const sysEs = buildLeaderSystem(leader, [workerA], "es");
    expect(sysEs).toContain("nunca sobrescribas un archivo fuente de entrada");
    expect(sysEs).toContain("en lugar de un meta-resumen");
  });

  it("preserves substantive plain-text answers after tool use and cross-reviews them without nudgedFinish destruction", async () => {
    let leaderTurns = 0;
    let reviewPrompts: string[] = [];
    const files: ProjectFile[] = [
      { id: "budget.md", name: "budget.md", content: "Total: €14,500. Deadline: 2026-05-15.", updatedAt: 1, versions: [] },
    ];
    const table = "| Item | Amount |\n| --- | --- |\n| Total | €14,500 |\n\nDeadline: 2026-05-15";
    const callModel: ModelCaller = async ({ role, messages }) => {
      if (role === "worker") {
        const userMsg = messages.find((m) => m.role === "user");
        if (userMsg?.role === "user") reviewPrompts.push(userMsg.content);
        return { text: "OK", toolCalls: [] };
      }
      leaderTurns += 1;
      if (leaderTurns === 1) return tool("read_file", { filename: "budget.md" }, "r1");
      return { text: table, toolCalls: [] };
    };
    const result = await runOrchestration({
      userMessage: "Make a budget table",
      files,
      leader,
      workers: [workerA],
      reviewer,
      reviewWithSecondModel: true,
      locale: "en",
      callModel,
    });
    expect(result.stoppedReason).toBe("finish");
    expect(result.message).toBe(table);
    // The table cites no file name, so the final citation check asks the Director once to restate it;
    // the mock repeats the same uncited table, so the original answer is kept.
    expect(leaderTurns).toBe(3);
    expect(reviewPrompts).toHaveLength(1);
    expect(reviewPrompts[0]).toContain("Proposed answer:");
    expect(reviewPrompts[0]).toContain("€14,500");
  });

  it("inlines small local project files on turn 1 and lets reviewer catch a missing fact before finishing", async () => {
    let leaderTurns = 0;
    let firstUserPrompt = "";
    const files: ProjectFile[] = [
      { id: "notes.md", name: "notes.md", content: "Total: €14,500. Quote expires 2026-05-10.", updatedAt: 1, versions: [] },
    ];
    const callModel: ModelCaller = async ({ role, messages }) => {
      if (role === "worker") {
        return { text: "- Missing quote expiration date 2026-05-10.", toolCalls: [] };
      }
      leaderTurns += 1;
      if (leaderTurns === 1) {
        const userMsg = messages.find((m) => m.role === "user");
        if (userMsg?.role === "user") firstUserPrompt = userMsg.content;
        return { text: "| Item | Amount |\n| --- | --- |\n| Total | €14,500 |", toolCalls: [] };
      }
      return tool("finish", { message: "| Item | Amount |\n| --- | --- |\n| Total | €14,500 |\n\nRisk: quote expires 2026-05-10." }, "f2");
    };
    const result = await runOrchestration({
      userMessage: "Summarize notes.md in a table and flag risks",
      files,
      leader,
      workers: [workerA],
      reviewer,
      reviewWithSecondModel: true,
      locale: "en",
      callModel,
    });
    expect(firstUserPrompt).toContain("notes.md");
    expect(firstUserPrompt).toContain("€14,500");
    expect(result.stoppedReason).toBe("finish");
    expect(result.message).toContain("2026-05-10");
    expect(result.reviewRounds).toBe(1);
  });

  it("executes independent delegate_to_worker calls in parallel", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let leaderTurns = 0;
    const callModel: ModelCaller = async ({ role, worker }) => {
      if (role === "worker") {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 25));
        inFlight -= 1;
        return { text: `Result from ${worker?.id}`, toolCalls: [] };
      }
      leaderTurns += 1;
      if (leaderTurns === 1) {
        return {
          text: "",
          toolCalls: [
            { id: "d1", name: "delegate_to_worker", arguments: { worker_id: "w1", instruction: "Analyze part A" } },
            { id: "d2", name: "delegate_to_worker", arguments: { worker_id: "w2", instruction: "Analyze part B" } },
          ],
        };
      }
      return tool("finish", { message: "Combined A and B." }, "f1");
    };
    const result = await runOrchestration({
      userMessage: "Analyze A and B",
      files: [],
      leader,
      workers: [workerA, workerB],
      locale: "en",
      callModel,
    });
    expect(result.stoppedReason).toBe("finish");
    expect(maxInFlight).toBe(2);
  });
});
