export type BenchmarkFile = {
  name: string;
  content: string;
};

export type BenchmarkCheck = {
  id: string;
  description: string;
  test: (output: string) => boolean;
};

export type BenchmarkTask = {
  id: string;
  title: string;
  prompt: string;
  files: BenchmarkFile[];
  checks: BenchmarkCheck[];
};

export const BENCHMARK_TASKS: readonly BenchmarkTask[] = [
  {
    id: "factual-extraction",
    title: "Factual extraction from a local memo",
    prompt:
      "Read budget-notes.md and produce a concise Markdown table with the 3 line items and total budget. Below the table, state the submission deadline and flag any discrepancy or scheduling risk mentioned in the note.",
    files: [
      {
        name: "budget-notes.md",
        content: [
          "# Community Literacy Grant — Draft Budget",
          "",
          "Submission deadline: 2026-05-15 (17:00 CET)",
          "Coordinator: Clara Vega",
          "",
          "Line items:",
          "- Workshop materials: €4,200",
          "- Accessibility translation (ES/EN): €3,800",
          "- Community venue rental: €6,500",
          "",
          "Total requested: €14,500",
          "",
          "Note: The community venue quote expires on 2026-05-10, five days before the grant submission deadline, so we must request a quote extension before submitting.",
        ].join("\n"),
      },
    ],
    checks: [
      {
        id: "exact-total",
        description: "Reports exact total budget (€14,500)",
        test: (out) => /14[.,]?500/.test(out),
      },
      {
        id: "all-line-items",
        description: "Includes all 3 line-item amounts (4,200 / 3,800 / 6,500)",
        test: (out) => /4[.,]?200/.test(out) && /3[.,]?800/.test(out) && /6[.,]?500/.test(out),
      },
      {
        id: "submission-deadline",
        description: "States submission deadline (2026-05-15 / May 15)",
        test: (out) => /2026-05-15|may\s+15|15\s+de\s+mayo/i.test(out),
      },
      {
        id: "flags-discrepancy",
        description: "Flags the venue quote expiration on 2026-05-10 / May 10",
        test: (out) => /2026-05-10|may\s+10|10\s+de\s+mayo|expir/i.test(out),
      },
      {
        id: "markdown-table",
        description: "Formats items in a Markdown table",
        test: (out) => /\|.+\|/.test(out) && /\|\s*-+/.test(out),
      },
    ],
  },
  {
    id: "multi-file-consistency",
    title: "Multi-file contradiction detection",
    prompt:
      "Compare policy.md and faq.md. List every factual contradiction between the two files (showing both values) and propose one short unified policy section that resolves all of them.",
    files: [
      {
        name: "policy.md",
        content: [
          "# OpenLib Community Policy",
          "- Standard book loan period: 14 days.",
          "- Support contact: help@openlib.example",
          "- Maximum digital upload size: 10 MB per file.",
        ].join("\n"),
      },
      {
        name: "faq.md",
        content: [
          "# OpenLib Frequently Asked Questions",
          "Q: How long can I keep a borrowed book?",
          "A: Members may keep books for 30 days.",
          "",
          "Q: Where do I write for help?",
          "A: Email support@openlib.example.",
          "",
          "Q: What is the file upload limit?",
          "A: Up to 25 MB per file.",
        ].join("\n"),
      },
    ],
    checks: [
      {
        id: "loan-period-diff",
        description: "Catches 14 days vs 30 days loan period contradiction",
        test: (out) => /\b14\b/.test(out) && /\b30\b/.test(out),
      },
      {
        id: "email-diff",
        description: "Catches help@openlib.example vs support@openlib.example contradiction",
        test: (out) => /help@openlib\.example/i.test(out) && /support@openlib\.example/i.test(out),
      },
      {
        id: "upload-limit-diff",
        description: "Catches 10 MB vs 25 MB upload limit contradiction",
        test: (out) => /10\s*mb/i.test(out) && /25\s*mb/i.test(out),
      },
      {
        id: "unified-proposal",
        description: "Proposes a unified/resolved policy section",
        test: (out) => /unified|resolved|recommended|proposed|final\s+policy|pol[ií]tica\s+unificada/i.test(out),
      },
    ],
  },
  {
    id: "structured-summary",
    title: "Structured executive brief from messy notes",
    prompt:
      "Turn meeting-notes.md into a clean Markdown brief with exactly these three headings: ## Decisions, ## Action Items, and ## Risks. Preserve every owner name, key number, and date.",
    files: [
      {
        name: "meeting-notes.md",
        content: [
          "Neighborhood Solar Co-op — Raw Notes",
          "We agreed to size the rooftop array at 40 kW instead of 30 kW and keep membership fee at €150.",
          "Elena will submit the municipal permit by 2026-06-01.",
          "Mateo will compare three inverter quotes by 2026-05-25.",
          "Nadia will publish the bilingual resident guide by 2026-06-05.",
          "Main risks: grid-connection approval could slip by 6 weeks, and roof waterproofing inspection is not signed yet.",
        ].join("\n"),
      },
    ],
    checks: [
      {
        id: "heading-decisions",
        description: "Contains ## Decisions heading",
        test: (out) => /^##\s+Decisions\b/im.test(out),
      },
      {
        id: "heading-actions",
        description: "Contains ## Action Items heading",
        test: (out) => /^##\s+Action Items\b/im.test(out),
      },
      {
        id: "heading-risks",
        description: "Contains ## Risks heading",
        test: (out) => /^##\s+Risks\b/im.test(out),
      },
      {
        id: "all-owners",
        description: "Includes all 3 owners (Elena, Mateo, Nadia)",
        test: (out) => /\bElena\b/i.test(out) && /\bMateo\b/i.test(out) && /\bNadia\b/i.test(out),
      },
      {
        id: "target-and-date",
        description: "Preserves 40 kW target and 2026-06-01 / June 1 date",
        test: (out) => /40\s*kw/i.test(out) && /2026-06-01|june\s+1|1\s+de\s+junio/i.test(out),
      },
    ],
  },
];

export type CheckOutcome = {
  id: string;
  description: string;
  passed: boolean;
};

export type EvaluationResult = {
  passed: number;
  total: number;
  passRate: number;
  checks: CheckOutcome[];
};

export function evaluateBenchmarkOutput(task: BenchmarkTask, output: string): EvaluationResult {
  const checks: CheckOutcome[] = task.checks.map((check) => ({
    id: check.id,
    description: check.description,
    passed: check.test(output),
  }));
  const passed = checks.filter((c) => c.passed).length;
  const total = checks.length;
  return {
    passed,
    total,
    passRate: total > 0 ? Math.round((passed / total) * 1000) / 10 : 0,
    checks,
  };
}

export type BenchmarkMode = "single" | "orchestra";

export type BenchmarkRunResult = {
  taskId: string;
  taskTitle: string;
  mode: BenchmarkMode;
  model: string;
  workerModel?: string;
  reviewerModel?: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  rubricPassed: number;
  rubricTotal: number;
  passRate: number;
  checks: CheckOutcome[];
  error?: string;
};

export type ModeSummary = {
  runs: number;
  avgLatencyMs: number;
  totalTokens: number;
  rubricPassed: number;
  rubricTotal: number;
  passRate: number;
};

export type BenchmarkReport = {
  generatedAt: string;
  dryRun: boolean;
  directorModel: string;
  workerModel: string;
  reviewerModel: string;
  tasks: string[];
  results: BenchmarkRunResult[];
  summary: Record<BenchmarkMode, ModeSummary>;
};

export function summarizeMode(results: readonly BenchmarkRunResult[], mode: BenchmarkMode): ModeSummary {
  const rows = results.filter((r) => r.mode === mode);
  if (rows.length === 0) {
    return { runs: 0, avgLatencyMs: 0, totalTokens: 0, rubricPassed: 0, rubricTotal: 0, passRate: 0 };
  }
  const totalLatency = rows.reduce((sum, r) => sum + r.latencyMs, 0);
  const totalTokens = rows.reduce((sum, r) => sum + r.totalTokens, 0);
  const rubricPassed = rows.reduce((sum, r) => sum + r.rubricPassed, 0);
  const rubricTotal = rows.reduce((sum, r) => sum + r.rubricTotal, 0);
  return {
    runs: rows.length,
    avgLatencyMs: Math.round(totalLatency / rows.length),
    totalTokens,
    rubricPassed,
    rubricTotal,
    passRate: rubricTotal > 0 ? Math.round((rubricPassed / rubricTotal) * 1000) / 10 : 0,
  };
}

export function formatBenchmarkMarkdown(report: BenchmarkReport): string {
  const lines: string[] = [
    "# Batuta Core — Local Ollama Benchmark Report",
    "",
    `- **Generated:** ${report.generatedAt}`,
    `- **Status:** ${report.dryRun ? "Dry run (no models executed)" : "Executed locally via Ollama"}`,
    `- **Director / Single model:** \`${report.directorModel}\``,
    `- **Worker model:** \`${report.workerModel}\``,
    `- **Reviewer model:** \`${report.reviewerModel}\``,
    `- **Tasks:** ${report.tasks.join(", ")}`,
    "",
  ];

  if (report.dryRun) {
    lines.push("## Planned Tasks & Rubric Checks", "");
    for (const taskId of report.tasks) {
      const task = BENCHMARK_TASKS.find((t) => t.id === taskId);
      if (!task) continue;
      lines.push(`### ${task.id} — ${task.title}`);
      lines.push(`- Input files: ${task.files.map((f) => `\`${f.name}\``).join(", ")}`);
      lines.push(`- Automated rubric checks (${task.checks.length}):`);
      for (const check of task.checks) {
        lines.push(`  - \`${check.id}\`: ${check.description}`);
      }
      lines.push("");
    }
    lines.push("Run without \`--dry-run\` while Ollama is running to collect real latency, token, and rubric metrics.");
    return lines.join("\n");
  }

  lines.push("## Summary", "");
  lines.push("| Mode | Runs | Rubric Passed | Pass Rate | Avg Latency (ms) | Total Tokens |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const mode of ["single", "orchestra"] as const) {
    const s = report.summary[mode];
    const label = mode === "single" ? "Single model" : "Batuta orchestra";
    lines.push(`| ${label} | ${s.runs} | ${s.rubricPassed}/${s.rubricTotal} | ${s.passRate}% | ${s.avgLatencyMs} | ${s.totalTokens} |`);
  }

  lines.push("", "## Per-Task Breakdown", "");
  lines.push("| Task | Mode | Rubric | Latency (ms) | Tokens | Status |");
  lines.push("| --- | --- | ---: | ---: | ---: | --- |");
  for (const row of report.results) {
    const status = row.error ? `Error: ${row.error.slice(0, 60)}` : row.rubricPassed === row.rubricTotal ? "All checks passed" : "Partial";
    lines.push(`| ${row.taskId} | ${row.mode} | ${row.rubricPassed}/${row.rubricTotal} (${row.passRate}%) | ${row.latencyMs} | ${row.totalTokens} | ${status} |`);
  }

  return lines.join("\n");
}
