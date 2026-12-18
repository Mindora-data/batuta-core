# Batuta Core

[Leer en español](README.es.md) · [Hosted web version](https://batuta.mindoralabs.net)

**Open-source multi-AI orchestration engine and local web app.**
One AI leads, the others execute and check each other's work — running privately on your own computer with [Ollama](https://ollama.com), with no subscriptions, no accounts, and no vendor lock-in.

## Why Batuta Core?

- **Built for everyone, not just AI engineers:** bilingual (ES/EN), minimalist black-and-white interface with simple switches (**Your AIs** + **Leads**).
- **Private by default:** runs locally with Ollama on `localhost:11434`. Your files and prompts never leave your machine.
- **No single-vendor lock-in:** use free local open-weights models (`qwen3.5:9b` recommended, `gemma4:e4b` light option), or optionally mix in your own API keys (OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, OpenRouter).
- **Cross-checked results:** a Director delegates work to worker models and an optional second model reviews deliverables before saving them.

## Quickstart (3 commands)

Requires Node.js 18+ and [Ollama](https://ollama.com).

```bash
# 1. Download a local open model
ollama pull qwen3.5:9b

# 2. Clone and install Batuta Core
git clone https://github.com/Mindora-data/batuta-core.git
cd batuta-core
npm install

# 3. Start the local web app (opens directly with no login)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Batuta automatically detects your local Ollama models.

> Tip: Install a second light model (`ollama pull gemma4:e4b`) so a different model can cross-check your Director's work.

## CLI mode

You can also run Director → Worker → Cross-Review directly from your terminal on any local folder:

```bash
npm run cli -- "Summarize these files into report.md and check it with another AI" --dir .
```

Options: `--director <model>`, `--worker <model>`, `--reviewer <model>`, `--lang es|en`, `--no-review`, `--no-write`.

## Architecture

- `src/lib/orchestration.ts` — Core orchestration loop (Director planning, tool calls, worker delegation, file writes with versioning, second-model cross-review, partial answers on step limits).
- `src/lib/orchestra.ts` — Team state, Director failover, and model selection.
- `src/lib/arbitration.ts` & `src/lib/review-limits.ts` — Review rounds, convergence detection, and disagreement handling.
- `src/lib/providers.ts`, `src/lib/ollama.ts`, `src/lib/ollama-fetch.ts` — Unified provider layer with loopback-only Ollama support and SSRF protection for remote endpoints.
- `src/lib/repo-investigate.ts`, `src/lib/multi-repo.ts`, `src/lib/workspaces.ts` — Multi-repo context and safe relative path handling.
- `src/components/LocalApp.tsx` — Minimalist ES/EN local web interface.
- `cli/batuta.ts` — Local folder CLI.

## Checks

```bash
npm test
npm run typecheck
npm run build
```

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Pablo Marín Soto / Mindora Labs.
