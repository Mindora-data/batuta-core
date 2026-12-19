import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  BENCHMARK_TASKS,
  evaluateBenchmarkOutput,
  formatBenchmarkMarkdown,
  summarizeMode,
  type BenchmarkReport,
  type BenchmarkRunResult,
  type BenchmarkTask,
} from "../src/lib/benchmark";
import type { Locale } from "../src/lib/i18n";
import { localAiStatus } from "../src/lib/ollama";
import { runOrchestration } from "../src/lib/orchestration";
import { complete } from "../src/lib/providers";
import type { ModelCaller, ProjectFile, Worker } from "../src/lib/types";
import { estimateTokens } from "../src/lib/usage";

type CliOptions = {
  help: boolean;
  dryRun: boolean;
  taskId: string;
  director: string;
  worker: string;
  reviewer: string;
  locale: Locale;
  outDir: string;
};

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    help: false,
    dryRun: false,
    taskId: "",
    director: "",
    worker: "",
    reviewer: "",
    locale: "en",
    outDir: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--task" && argv[i + 1]) opts.taskId = argv[++i];
    else if (arg === "--director" && argv[i + 1]) opts.director = argv[++i];
    else if (arg === "--worker" && argv[i + 1]) opts.worker = argv[++i];
    else if (arg === "--reviewer" && argv[i + 1]) opts.reviewer = argv[++i];
    else if (arg === "--lang" && argv[i + 1]) opts.locale = argv[++i] === "es" ? "es" : "en";
    else if (arg === "--out" && argv[i + 1]) opts.outDir = argv[++i];
    else if (arg === "-h" || arg === "--help") opts.help = true;
  }
  return opts;
}

function toProjectFiles(task: BenchmarkTask): ProjectFile[] {
  const now = Date.now();
  return task.files.map((f) => ({
    id: f.name,
    name: f.name,
    content: f.content,
    updatedAt: now,
    versions: [],
  }));
}

async function runSingleMode(task: BenchmarkTask, model: string, locale: Locale): Promise<BenchmarkRunResult> {
  const fileContext = task.files.map((f) => `### ${f.name}\n${f.content}`).join("\n\n");
  const userContent = `${task.prompt}\n\nFiles:\n${fileContext}`;
  const started = performance.now();
  try {
    const res = await complete(
      {
        provider: "ollama",
        model,
        apiKey: "",
        messages: [
          { role: "system", content: "You are a helpful, accurate assistant. Answer clearly and follow all formatting requirements." },
          { role: "user", content: userContent },
        ],
        temperature: 0.2,
      },
      fetch,
      locale,
    );
    const latencyMs = Math.round(performance.now() - started);
    const inputTokens = res.usage?.inputTokens ?? estimateTokens(userContent);
    const outputTokens = res.usage?.outputTokens ?? estimateTokens(res.text);
    const evaluation = evaluateBenchmarkOutput(task, res.text);
    return {
      taskId: task.id,
      taskTitle: task.title,
      mode: "single",
      model,
      latencyMs,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      rubricPassed: evaluation.passed,
      rubricTotal: evaluation.total,
      passRate: evaluation.passRate,
      checks: evaluation.checks,
    };
  } catch (err) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      mode: "single",
      model,
      latencyMs: Math.round(performance.now() - started),
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      rubricPassed: 0,
      rubricTotal: task.checks.length,
      passRate: 0,
      checks: task.checks.map((c) => ({ id: c.id, description: c.description, passed: false })),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function runOrchestraMode(
  task: BenchmarkTask,
  directorModel: string,
  workerModel: string,
  reviewerModel: string,
  locale: Locale,
): Promise<BenchmarkRunResult> {
  const started = performance.now();
  let inputTokens = 0;
  let outputTokens = 0;

  const workerDef: Worker = {
    id: "w1",
    name: workerModel,
    provider: "ollama",
    model: workerModel,
    role: "Executes analysis and writes accurate, well-structured deliverables.",
    enabled: true,
  };
  const reviewerDef: Worker = {
    id: "r1",
    name: reviewerModel,
    provider: "ollama",
    model: reviewerModel,
    role: "Checks every number, name, date, and requirement against the source files.",
    enabled: true,
  };

  const callModel: ModelCaller = async ({ role, worker, messages, tools, temperature, signal }) => {
    const model = role === "leader" ? directorModel : worker?.model || workerModel;
    const res = await complete({ provider: "ollama", model, apiKey: "", messages, tools, temperature, signal }, fetch, locale);
    inputTokens += res.usage?.inputTokens ?? 0;
    outputTokens += res.usage?.outputTokens ?? estimateTokens(res.text);
    return res;
  };

  try {
    const initialFiles = toProjectFiles(task);
    const initialContentByName = new Map(initialFiles.map((f) => [f.name, f.content]));
    const output = await runOrchestration({
      userMessage: task.prompt,
      files: initialFiles,
      leader: { provider: "ollama", model: directorModel, instructions: "" },
      workers: [workerDef],
      callModel,
      locale,
      allowRelativePaths: true,
      reviewWithSecondModel: true,
      reviewer: reviewerDef,
    });
    const latencyMs = Math.round(performance.now() - started);
    const changedFilesText = output.files
      .filter((f) => initialContentByName.get(f.name) !== f.content)
      .map((f) => f.content)
      .join("\n\n");
    const combinedOutput = [output.message, changedFilesText].filter(Boolean).join("\n\n");
    const evaluation = evaluateBenchmarkOutput(task, combinedOutput);
    return {
      taskId: task.id,
      taskTitle: task.title,
      mode: "orchestra",
      model: directorModel,
      workerModel,
      reviewerModel,
      latencyMs,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      rubricPassed: evaluation.passed,
      rubricTotal: evaluation.total,
      passRate: evaluation.passRate,
      checks: evaluation.checks,
    };
  } catch (err) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      mode: "orchestra",
      model: directorModel,
      workerModel,
      reviewerModel,
      latencyMs: Math.round(performance.now() - started),
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      rubricPassed: 0,
      rubricTotal: task.checks.length,
      passRate: 0,
      checks: task.checks.map((c) => ({ id: c.id, description: c.description, passed: false })),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`batuta-core local benchmark harness (Apache-2.0)

Compares a single local Ollama model vs. Batuta orchestra (Director + Worker + Cross-Review)
on 3 deterministic local tasks with automated rubric checks.

Usage:
  npm run benchmark -- [options]

Options:
  --dry-run             Print benchmark plan and rubric checks without calling Ollama
  --task <id>           Run only one task (factual-extraction | multi-file-consistency | structured-summary)
  --director <model>    Ollama model for single mode & Director (default: qwen3.5:9b or first installed)
  --worker <model>      Ollama model for Worker (default: gemma4:e4b or Director)
  --reviewer <model>    Ollama model for Reviewer (default: Worker)
  --lang en|es          Locale (default: en)
  --out <dir>           Save benchmark-report.json and benchmark-report.md to this directory
`);
    process.exit(0);
  }

  const selectedTasks = opts.taskId
    ? BENCHMARK_TASKS.filter((t) => t.id === opts.taskId)
    : [...BENCHMARK_TASKS];

  if (selectedTasks.length === 0) {
    console.error(`Unknown task "${opts.taskId}". Available: ${BENCHMARK_TASKS.map((t) => t.id).join(", ")}`);
    process.exit(1);
  }

  if (opts.dryRun) {
    const report: BenchmarkReport = {
      generatedAt: new Date().toISOString(),
      dryRun: true,
      directorModel: opts.director || "qwen3.5:9b",
      workerModel: opts.worker || "gemma4:e4b",
      reviewerModel: opts.reviewer || opts.worker || "gemma4:e4b",
      tasks: selectedTasks.map((t) => t.id),
      results: [],
      summary: {
        single: summarizeMode([], "single"),
        orchestra: summarizeMode([], "orchestra"),
      },
    };
    const md = formatBenchmarkMarkdown(report);
    if (opts.outDir) {
      const absOut = path.resolve(opts.outDir);
      await mkdir(absOut, { recursive: true });
      await writeFile(path.join(absOut, "benchmark-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
      await writeFile(path.join(absOut, "benchmark-report.md"), md + "\n", "utf8");
    }
    console.log(md);
    return;
  }

  const status = await localAiStatus();
  if (!status.running) {
    console.error("Ollama is not running on http://localhost:11434. Start Ollama first (https://ollama.com).");
    process.exit(1);
  }
  if (status.models.length === 0) {
    console.error("No Ollama models installed. Download qwen3.5:9b first.");
    process.exit(1);
  }

  const pick = (preferred: string, fallback: string) =>
    preferred || status.models.find((m) => m.startsWith(fallback)) || status.models[0];

  const directorModel = pick(opts.director, "qwen3.5:9b");
  const workerModel = pick(opts.worker, "gemma4:e4b");
  const reviewerModel = opts.reviewer || workerModel;

  const results: BenchmarkRunResult[] = [];
  for (const task of selectedTasks) {
    console.error(`[benchmark] running ${task.id} (single: ${directorModel})...`);
    results.push(await runSingleMode(task, directorModel, opts.locale));
    console.error(`[benchmark] running ${task.id} (orchestra: ${directorModel} -> ${workerModel} -> ${reviewerModel})...`);
    results.push(await runOrchestraMode(task, directorModel, workerModel, reviewerModel, opts.locale));
  }

  const report: BenchmarkReport = {
    generatedAt: new Date().toISOString(),
    dryRun: false,
    directorModel,
    workerModel,
    reviewerModel,
    tasks: selectedTasks.map((t) => t.id),
    results,
    summary: {
      single: summarizeMode(results, "single"),
      orchestra: summarizeMode(results, "orchestra"),
    },
  };

  const md = formatBenchmarkMarkdown(report);
  if (opts.outDir) {
    const absOut = path.resolve(opts.outDir);
    await mkdir(absOut, { recursive: true });
    await writeFile(path.join(absOut, "benchmark-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
    await writeFile(path.join(absOut, "benchmark-report.md"), md + "\n", "utf8");
    console.error(`[benchmark] saved report to ${absOut}`);
  }
  console.log(md);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
