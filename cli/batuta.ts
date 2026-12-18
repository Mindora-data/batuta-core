import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isSensitiveRelativePath, normalizeRelativePath } from "../src/lib/execution/safety";
import type { Locale } from "../src/lib/i18n";
import { localAiStatus } from "../src/lib/ollama";
import { runOrchestration } from "../src/lib/orchestration";
import { complete } from "../src/lib/providers";
import type { ModelCaller, ProjectFile, Worker } from "../src/lib/types";

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "out"]);
const MAX_FILES = 40;
const MAX_BYTES = 128 * 1024;

function parseArgs(argv: string[]) {
  let dir = ".";
  let director = "";
  let worker = "";
  let reviewer = "";
  let locale: Locale = "es";
  let noWrite = false;
  let noReview = false;
  const promptParts: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dir" && argv[i + 1]) {
      dir = argv[++i];
    } else if (arg === "--director" && argv[i + 1]) {
      director = argv[++i];
    } else if (arg === "--worker" && argv[i + 1]) {
      worker = argv[++i];
    } else if (arg === "--reviewer" && argv[i + 1]) {
      reviewer = argv[++i];
    } else if (arg === "--lang" && argv[i + 1]) {
      locale = argv[++i] === "en" ? "en" : "es";
    } else if (arg === "--no-write") {
      noWrite = true;
    } else if (arg === "--no-review") {
      noReview = true;
    } else if (arg === "-h" || arg === "--help") {
      return { help: true, dir, director, worker, reviewer, locale, noWrite, noReview, prompt: "" };
    } else {
      promptParts.push(arg);
    }
  }
  return { help: false, dir, director, worker, reviewer, locale, noWrite, noReview, prompt: promptParts.join(" ").trim() };
}

async function loadFolderFiles(rootDir: string): Promise<ProjectFile[]> {
  const out: ProjectFile[] = [];
  async function walk(current: string) {
    if (out.length >= MAX_FILES) return;
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (out.length >= MAX_FILES) return;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const full = path.join(current, entry.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        if (isSensitiveRelativePath(rel)) continue;
        const info = await stat(full);
        if (info.size > MAX_BYTES) continue;
        const buf = await readFile(full);
        if (buf.includes(0)) continue; // skip binary
        out.push({ id: rel, name: rel, content: buf.toString("utf8"), updatedAt: info.mtimeMs, versions: [] });
      }
    }
  }
  await walk(rootDir);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.prompt) {
    console.log(`batuta-core — local multi-AI orchestration with Ollama (Apache-2.0)

Usage:
  npm run cli -- "Summarize these files and check the result" --dir .

Options:
  --dir <path>        Working folder (default: .)
  --director <model>  Ollama model for the Director (default: qwen3.5:9b or first installed)
  --worker <model>    Ollama model for the Worker (default: gemma4:e4b or Director)
  --reviewer <model>  Ollama model for the Reviewer (default: Worker)
  --lang es|en        Response language (default: es)
  --no-review         Skip second-model cross-review
  --no-write          Print result without writing modified files to disk
`);
    process.exit(args.help ? 0 : 1);
  }

  const status = await localAiStatus();
  if (!status.running) {
    console.error("Ollama is not running on http://localhost:11434. Start Ollama first (https://ollama.com).");
    process.exit(1);
  }
  if (status.models.length === 0) {
    console.error("No Ollama models installed. Run: ollama pull qwen3.5:9b");
    process.exit(1);
  }

  const pick = (preferred: string, fallback: string) =>
    preferred || status.models.find((m) => m.startsWith(fallback)) || status.models[0];

  const directorModel = pick(args.director, "qwen3.5:9b");
  const workerModel = pick(args.worker, "gemma4:e4b");
  const reviewerModel = args.reviewer || workerModel;

  const absDir = path.resolve(args.dir);
  const initialFiles = await loadFolderFiles(absDir);
  const initialMap = new Map(initialFiles.map((f) => [f.name, f.content]));

  console.error(`[batuta-core] dir=${absDir} files=${initialFiles.length} director=${directorModel} worker=${workerModel}`);

  const workerDef: Worker = {
    id: "w1",
    name: workerModel,
    provider: "ollama",
    model: workerModel,
    role: args.locale === "es" ? "Ejecuta tareas y redacta entregas claras." : "Executes tasks and writes clear deliverables.",
    enabled: true,
  };
  const reviewerDef: Worker = {
    id: "r1",
    name: reviewerModel,
    provider: "ollama",
    model: reviewerModel,
    role: args.locale === "es" ? "Revisa el resultado." : "Reviews the result.",
    enabled: true,
  };

  const callModel: ModelCaller = async ({ role, worker, messages, tools, temperature, signal }) => {
    const model = role === "leader" ? directorModel : worker?.model || workerModel;
    return complete({ provider: "ollama", model, apiKey: "", messages, tools, temperature, signal }, fetch, args.locale);
  };

  const output = await runOrchestration({
    userMessage: args.prompt,
    files: initialFiles,
    leader: { provider: "ollama", model: directorModel, instructions: "" },
    workers: [workerDef],
    callModel,
    locale: args.locale,
    allowRelativePaths: true,
    ...(!args.noReview && reviewerModel !== directorModel ? { reviewWithSecondModel: true, reviewer: reviewerDef } : {}),
    onActivity: (activity) => console.error(`  · ${activity.label}`),
  });

  if (!args.noWrite) {
    for (const file of output.files) {
      if (initialMap.get(file.name) === file.content) continue;
      const safe = normalizeRelativePath(file.name);
      if (isSensitiveRelativePath(safe)) continue;
      const target = path.resolve(absDir, safe);
      if (!target.startsWith(absDir + path.sep)) continue;
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.content, "utf8");
      console.error(`  ✓ saved ${safe}`);
    }
  }

  console.log("\n" + output.message);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
