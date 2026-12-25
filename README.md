# Batuta Core

[Leer en español](README.es.md) · [Hosted web version](https://batuta.mindoralabs.net)

**Open-source multi-AI orchestration engine and local web app.**
One AI leads, the others execute and check each other's work — running privately on your own computer with [Ollama](https://ollama.com), with no subscriptions, no accounts, and no vendor lock-in.

## Why Batuta Core?

- **Built for everyone, not just AI engineers:** bilingual (ES/EN), minimalist black-and-white interface with simple switches (**Your AIs** + **Leads**).
- **Private by default:** runs locally with Ollama on `localhost:11434` or any OpenAI-compatible server (LM Studio, vLLM, llama.cpp, lab GPUs). Your files and prompts never leave your machine.
- **No terminal needed for models:** download free open-weights models (`qwen3.5:9b` recommended, `gemma4:e4b` light/review) in one click right inside the web app with live progress.
- **No single-vendor lock-in:** use free local Ollama models, or optionally mix in your own API keys (OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, OpenRouter).
- **Cross-checked results:** a Director delegates work to worker models and an optional second model reviews deliverables before saving them.
- **Complex multi-AI templates & guided mode:** five ready-made projects built for a team of models — adversarial decision committee, cross-document forensic audit, scientific & methodology stress-test, complex project blueprint with a Plan B, and a continuity audit for long manuscripts or dossiers. Or answer three plain questions in **“Batuta guides you”**, and mid-conversation ask **“Not sure how to continue?”** so the Director proposes next steps and clarifying questions. Template rules are added to the project instructions without removing what you already wrote.
- **Clickable workspace file citations:** answers that name project files show a discreet **“Cited sources”** row; each pill (for example `protocol.md · p. 4`) opens that file in the Files tab. A file name that is cited but missing from the workspace is flagged separately, so invented references stand out.
- **Exportable verification report:** **Report** builds a local dossier of the conversation — requests, project instructions, files and cited sources, the step-by-step trace of delegations and Reviewer checks, and the final answer — downloadable as Markdown (`.md`) or HTML (`.html`), printable / savable as PDF, or copyable as a summary. It is generated in your browser and never leaves your computer, which suits labs and researchers who need an auditable trail.

## Quickstart

Requires Node.js 18+ and [Ollama](https://ollama.com/download).

```bash
# 1. Clone and install Batuta Core
git clone https://github.com/Mindora-data/batuta-core.git
cd batuta-core
npm install

# 2. Start the local web app (opens directly with no login)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000):

- If Ollama is running, Batuta automatically detects your local models.
- If you haven't downloaded a model yet, open **Settings → Your AIs** (or use the home prompt) and click **Download `qwen3.5:9b`** or **Download `gemma4:e4b`** — no `ollama pull` command required.
- If Ollama isn't running yet, the app shows a direct link to `ollama.com/download` and a **Check again** button.

## Any OpenAI-compatible server (LM Studio, vLLM, llama.cpp, lab GPUs)

Batuta Core is not locked to Ollama. Besides Ollama, it works with **any open-source model server that speaks the OpenAI API**: [LM Studio](https://lmstudio.ai), [vLLM](https://docs.vllm.ai), [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server`, Hugging Face TGI, or your lab's own GPU server.

1. Start your server (for example LM Studio's local server on `http://localhost:1234/v1`, vLLM on `http://localhost:8000/v1`, or llama.cpp on `http://localhost:8080/v1`).
2. Open **Settings → Your AIs → Custom server (LM Studio, vLLM…)**, pick a preset or type the address (plus an optional API key), and click **Detect models**.
3. Turn the detected models on and choose the Director. They mix freely with Ollama models, for example Qwen on Ollama as Director and a lab model on vLLM as Specialist or Reviewer.

If a server does not expose `/v1/models`, type the model name by hand. The address and model list stay in your browser; an optional key follows the same browser-only storage as the other API keys.

## CLI mode

You can also run Director → Worker → Cross-Review directly from your terminal on any local folder:

```bash
npm run cli -- "Summarize these files into report.md and check it with another AI" --dir .
```

Options: `--director <model>`, `--worker <model>`, `--reviewer <model>`, `--lang es|en`, `--no-review`, `--no-write`.

## Local benchmark harness

Batuta Core includes a reproducible, zero-cost local benchmark script (`benchmarks/run-local-benchmark.ts`) that compares a **single local Ollama model** against **Batuta orchestra** (Director + Worker + second-model cross-review) on 3 deterministic local tasks (factual extraction, multi-file contradiction detection, and structured executive brief) with automated rubric checks:

```bash
# Preview tasks and rubric checks without calling Ollama
npm run benchmark -- --dry-run

# Run all 3 tasks against your local Ollama models and save JSON + Markdown reports
npm run benchmark -- --out benchmarks/results

# Run a single task with explicit models
npm run benchmark -- --task factual-extraction --director qwen3.5:9b --worker gemma4:e4b
```

### Local benchmark results (CPU-only Ollama)

Measured on an 8-core Intel Xeon Linux host (15 GB RAM, CPU-only, Ollama `0.40.24`, default `OLLAMA_REASONING_EFFORT=none`) across all 3 tasks (14 automated rubric checks total):

```bash
npm run benchmark -- --director qwen3.5:4b --worker gemma4:e4b --reviewer gemma4:e4b
```

| Mode | Models | Rubric Passed | Pass Rate | Avg Latency | Total Tokens |
| --- | --- | ---: | ---: | ---: | ---: |
| Single model | `qwen3.5:4b` | 13/14 | 92.9% | 12.1 s | 1,079 |
| Batuta orchestra (baseline, pre-tuning) | `qwen3.5:4b` → `qwen3.5:4b` → `qwen3.5:4b` | 3/14 | 21.4% | 41.0 s | 23,584 |
| Batuta orchestra (tuned, same-model) | `qwen3.5:4b` → `qwen3.5:4b` → `qwen3.5:4b` | **14/14** | **100%** | 50.5 s | 18,752 |
| Batuta orchestra (tuned, multi-model) | `qwen3.5:4b` → `gemma4:e4b` → `gemma4:e4b` | **14/14** | **100%** | **36.1 s** | **16,052** |

Per-task breakdown (`qwen3.5:4b` single vs. `qwen3.5:4b` + `gemma4:e4b` orchestra):
- `factual-extraction`: Single **4/5 (80%)** vs. Orchestra **5/5 (100%)**
- `multi-file-consistency`: Single **4/4 (100%)** vs. Orchestra **4/4 (100%)**
- `structured-summary`: Single **5/5 (100%)** vs. Orchestra **5/5 (100%)**

Key tuning changes behind the jump from 21.4% to 100%: preserving substantive Director deliverables directly instead of nudging into meta-summaries, extending second-model cross-review to verifiable chat answers (with a dedicated reviewer system prompt and the proposed answer attached), inlining small local project files on turn 1, and parallelizing independent read/delegation tool calls.

## 1 open model vs Batuta Orchestra — Real local cases

Two complex, multi-file cases were run end to end on local Ollama models (CPU only) on 25 December 2026, using the real `runOrchestration` engine and the real Verification Report code. Every answer in [`benchmarks/showcase/results.json`](benchmarks/showcase/results.json) is stored exactly as the model returned it, and both answers are scored with the same deterministic ground-truth checks (3 planted issues per case).

- **Case 1 — Cross-document audit (lab procurement):** contract, budget quote, lab protocol and amendment email ([files](benchmarks/showcase/cases/cross-document-audit), [Verification Report](benchmarks/showcase/reports/cross-document-audit-report.md)).
- **Case 2 — Scientific & method review (pre-submission):** abstract, methods, results table and ethics notes ([files](benchmarks/showcase/cases/scientific-review), [Verification Report](benchmarks/showcase/reports/scientific-review-report.md)).

| Case | 1 open model alone (`qwen3.5:4b`) | Batuta Orchestra (`qwen3.5:4b` Director → `gemma4:e4b` Specialist → `gemma4:e4b` Reviewer) |
| --- | --- | --- |
| Cross-document audit | **2/3** caught · 186.7 s · cited 4/4 files | **2/3** caught · 1611.9 s · cited 4/4 files |
| Scientific & method review | **3/3** caught · 107.8 s · cited 2/4 files | **3/3** caught · 548.7 s · cited 3/4 files |

Ground-truth checks (✓ caught, ✗ missed):

| Check | 1 model | Orchestra |
| --- | :-: | :-: |
| RG-410 quoted at 57.50 EUR, above the 48.00 EUR contract cap (Annex I) | ✗ | ✓ |
| Quote applies 25 working days' delivery from an unsigned amendment; clause 5.1 (15 working days) still applies | ✓ | ✗ |
| RG-330 (420.00 EUR) billed although protocol v3.2 removed it | ✓ | ✓ |
| Abstract says n = 120 and all completed; 28 dropped out, n = 92 analysed | ✓ | ✓ |
| Abstract claims 18% improvement; results table shows 10.0% relative change | ✓ | ✓ |
| Abstract claims p < 0.05 and a causal effect; between-group p = 0.21, assessors not blinded | ✓ | ✓ |

**What changed since the first recorded run:** the first run (published in this section before) showed the Orchestra catching fewer issues than the single model (1/3 and 2/3 vs 3/3 and 3/3). It exposed two orchestration faults with small local models: the Director answered multi-file requests without calling the Specialist, and a finished answer could be labelled as cut off by the length limit; the Orchestra also lost file citations and, in the scientific case, described the abstract as "corrected" although no file was changed. The engine now runs an independent Specialist pass before the Director answers whenever there are two or more project files, only marks an answer as cut off when the reply that delivered it was actually truncated, asks the Director once to restore file citations or drop claims of edits that never happened, and asks the Reviewer to flag missing citations, unmade edits and issues missed in the source files.

**Honest reading:** in this re-run after the fixes, the Orchestra delegated to the Specialist in both cases and matched the single open model: 2/3 vs 2/3 on the cross-document audit and 3/3 vs 3/3 on the scientific review. The two systems missed different things in the audit: the single model missed the RG-410 overcharge (it questioned the EQ-090 calibration price instead, which equals its cap), while the Orchestra missed the 25-working-day delivery taken from the unsigned amendment (it did flag the unsigned change to calibration-certificate age). Neither answer named `manuscript_abstract.md` in the scientific review. The Orchestra is also much slower on CPU (1611.9 s vs 186.7 s, and 548.7 s vs 107.8 s); in the audit, one Director call ran for 1056 s and Ollama logged that request ending with HTTP 500 after 15 minutes. These are single runs on small CPU models, not a statistical benchmark, and local models are not deterministic; they are published unchanged so anyone can inspect and reproduce them.

Reproduce locally (requires Ollama with `qwen3.5:4b` and `gemma4:e4b`):

```bash
npx tsx benchmarks/showcase/run-showcase.ts
```

`npx tsx benchmarks/showcase/run-showcase.ts --help` lists the options without contacting Ollama. Re-running overwrites `results.json` and the reports, and local models are not deterministic, so a new run can differ from the published one.

## Privacy & data flow

**Local mode (Batuta Core + Ollama)**
- 100% on-device: your files and prompts stay on your computer.
- Batuta Core talks to Ollama on loopback only (`127.0.0.1` / `localhost:11434`).
- Zero telemetry: no analytics and no calls to external servers.
- Apache-2.0 source: every network call is auditable in this repo.

**Optional remote API keys / hosted web ([batuta.mindoralabs.net](https://batuta.mindoralabs.net))**
- If you add a cloud provider key (OpenAI, Anthropic, Google, xAI…), only the content needed for that task is sent to the provider APIs you explicitly enable.
- On the hosted web app, files stay private per user in Supabase EU (`eu-west-1`) with forced Row Level Security and no anonymous access.
- Files are never made public by default; only if you choose to publish a generated website yourself.

## Architecture

- `src/lib/orchestration.ts` — Core orchestration loop (Director planning, tool calls, worker delegation, file writes with versioning, second-model cross-review, partial answers on step limits).
- `src/lib/orchestra.ts` — Team state, Director failover, and model selection.
- `src/lib/arbitration.ts` & `src/lib/review-limits.ts` — Review rounds, convergence detection, and disagreement handling.
- `src/lib/providers.ts`, `src/lib/ollama.ts`, `src/lib/ollama-pull.ts`, `src/lib/ollama-fetch.ts` — Unified provider layer with loopback-only Ollama support, in-app model pulling, and SSRF protection for remote endpoints.
- `src/lib/benchmark.ts` & `benchmarks/run-local-benchmark.ts` — Deterministic local tasks, automated rubric evaluator, and Markdown/JSON benchmark runner.
- `src/lib/repo-investigate.ts`, `src/lib/multi-repo.ts`, `src/lib/workspaces.ts` — Multi-repo context and safe relative path handling.
- `src/components/LocalApp.tsx` — Minimalist ES/EN local web interface with one-click Ollama model downloads.
- `cli/batuta.ts` — Local folder CLI.

## Checks

```bash
npm test
npm run typecheck
npm run build
```

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Pablo Marín Soto / Mindora Labs.
