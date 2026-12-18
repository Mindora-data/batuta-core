# Batuta Core

[Leer en español](README.es.md) · [Hosted web version](https://batuta.mindoralabs.net)

**Open-source multi-AI orchestration engine and local web app.**
One AI leads, the others execute and check each other's work — running privately on your own computer with [Ollama](https://ollama.com), with no subscriptions, no accounts, and no vendor lock-in.

## Why Batuta Core?

- **Built for everyone, not just AI engineers:** bilingual (ES/EN), minimalist black-and-white interface with simple switches (**Your AIs** + **Leads**).
- **Private by default:** runs locally with Ollama on `localhost:11434`. Your files and prompts never leave your machine.
- **No terminal needed for models:** download free open-weights models (`qwen3.5:9b` recommended, `gemma4:e4b` light/review) in one click right inside the web app with live progress.
- **No single-vendor lock-in:** use free local Ollama models, or optionally mix in your own API keys (OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, OpenRouter).
- **Cross-checked results:** a Director delegates work to worker models and an optional second model reviews deliverables before saving them.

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
