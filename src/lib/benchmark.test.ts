import { describe, expect, it } from "vitest";
import {
  BENCHMARK_TASKS,
  evaluateBenchmarkOutput,
  formatBenchmarkMarkdown,
  summarizeMode,
  type BenchmarkReport,
  type BenchmarkRunResult,
} from "@/lib/benchmark";

describe("BENCHMARK_TASKS & evaluateBenchmarkOutput", () => {
  it("defines 3 deterministic local tasks with non-empty files and checks", () => {
    expect(BENCHMARK_TASKS).toHaveLength(3);
    for (const task of BENCHMARK_TASKS) {
      expect(task.files.length).toBeGreaterThan(0);
      expect(task.checks.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("scores factual-extraction accurately for complete vs incomplete answers", () => {
    const task = BENCHMARK_TASKS[0];
    const good = [
      "| Item | Amount |",
      "| --- | --- |",
      "| Workshop materials | €4,200 |",
      "| Accessibility translation | €3,800 |",
      "| Community venue rental | €6,500 |",
      "| **Total** | **€14,500** |",
      "",
      "Deadline: 2026-05-15. Discrepancy: the venue quote expires on 2026-05-10.",
    ].join("\n");

    const goodEval = evaluateBenchmarkOutput(task, good);
    expect(goodEval.passed).toBe(5);
    expect(goodEval.passRate).toBe(100);

    const weakEval = evaluateBenchmarkOutput(task, "The budget looks reasonable.");
    expect(weakEval.passed).toBe(0);
    expect(weakEval.passRate).toBe(0);
  });

  it("scores multi-file-consistency and structured-summary accurately", () => {
    const consistency = BENCHMARK_TASKS[1];
    const cRes = evaluateBenchmarkOutput(
      consistency,
      "Contradictions: 14 days vs 30 days; help@openlib.example vs support@openlib.example; 10 MB vs 25 MB. Unified policy: 14 days, help@openlib.example, 25 MB.",
    );
    expect(cRes.passRate).toBe(100);

    const summary = BENCHMARK_TASKS[2];
    const sRes = evaluateBenchmarkOutput(
      summary,
      "## Decisions\n- 40 kW array\n## Action Items\n- Elena by 2026-06-01\n- Mateo\n- Nadia\n## Risks\n- Grid delay",
    );
    expect(sRes.passRate).toBe(100);
  });
});

describe("summarizeMode & formatBenchmarkMarkdown", () => {
  it("computes accurate aggregates and renders a clean Markdown report", () => {
    const results: BenchmarkRunResult[] = [
      {
        taskId: "factual-extraction",
        taskTitle: "Factual extraction",
        mode: "single",
        model: "qwen3.5:9b",
        latencyMs: 1200,
        inputTokens: 100,
        outputTokens: 80,
        totalTokens: 180,
        rubricPassed: 4,
        rubricTotal: 5,
        passRate: 80,
        checks: [],
      },
      {
        taskId: "factual-extraction",
        taskTitle: "Factual extraction",
        mode: "orchestra",
        model: "qwen3.5:9b",
        workerModel: "gemma4:e4b",
        reviewerModel: "gemma4:e4b",
        latencyMs: 2400,
        inputTokens: 250,
        outputTokens: 150,
        totalTokens: 400,
        rubricPassed: 5,
        rubricTotal: 5,
        passRate: 100,
        checks: [],
      },
    ];

    const report: BenchmarkReport = {
      generatedAt: "2026-12-18T12:00:00.000Z",
      dryRun: false,
      directorModel: "qwen3.5:9b",
      workerModel: "gemma4:e4b",
      reviewerModel: "gemma4:e4b",
      tasks: ["factual-extraction"],
      results,
      summary: {
        single: summarizeMode(results, "single"),
        orchestra: summarizeMode(results, "orchestra"),
      },
    };

    expect(report.summary.single.passRate).toBe(80);
    expect(report.summary.orchestra.passRate).toBe(100);

    const md = formatBenchmarkMarkdown(report);
    expect(md).toContain("Single model");
    expect(md).toContain("Batuta orchestra");
    expect(md).toContain("4/5");
    expect(md).toContain("5/5");
  });

  it("clearly labels dry-run reports without fabricating results", () => {
    const report: BenchmarkReport = {
      generatedAt: "2026-12-18T12:00:00.000Z",
      dryRun: true,
      directorModel: "qwen3.5:9b",
      workerModel: "gemma4:e4b",
      reviewerModel: "gemma4:e4b",
      tasks: ["factual-extraction"],
      results: [],
      summary: {
        single: summarizeMode([], "single"),
        orchestra: summarizeMode([], "orchestra"),
      },
    };
    const md = formatBenchmarkMarkdown(report);
    expect(md).toContain("Dry run (no models executed)");
    expect(md).toContain("factual-extraction");
  });
});
