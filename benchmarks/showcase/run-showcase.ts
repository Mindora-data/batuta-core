/**
 * Reproducible showcase: 1 open model alone vs Batuta Orchestra, on local Ollama models.
 *
 * For each case in ./cases/<case-id>/ the script:
 *   1. runs the BASELINE: one open model, single turn, the files pasted into the prompt;
 *   2. runs the ORCHESTRA: batuta-core's real runOrchestration (Director + Specialist + Reviewer)
 *      with the Project Rules of the matching template;
 *   3. scores both verbatim answers with the same deterministic ground-truth checks;
 *   4. builds the Orchestra's Verification Report with batuta-core's real report code;
 *   5. writes results.json and reports/<case-id>-report.{md,html}.
 *
 * Nothing in the saved outputs is edited: answers are stored exactly as the models returned them.
 *
 * Usage: npx tsx benchmarks/showcase/run-showcase.ts [--case <id>] [--baseline qwen3.5:4b]
 *        [--director qwen3.5:4b] [--worker gemma4:e4b] [--reviewer gemma4:e4b]
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanCitations } from "../../src/lib/citations";
import { PROJECT_TEMPLATES } from "../../src/lib/guided";
import { localAiStatus } from "../../src/lib/ollama";
import { runOrchestration } from "../../src/lib/orchestration";
import { complete } from "../../src/lib/providers";
import type { ModelCaller, ProjectFile, Worker } from "../../src/lib/types";
import { estimateTokens } from "../../src/lib/usage";
import { buildVerificationReport, reportToHtml, reportToMarkdown } from "../../src/lib/verificationReport";

const HERE = path.dirname(fileURLToPath(import.meta.url));

type Check = {
  id: string;
  /** What a correct answer must point out. */
  description: { en: string; es: string };
  /** Evidence in the source files (for readers). */
  evidence: { en: string; es: string };
  /** All groups must match; within a group, any pattern may match. Case-insensitive. */
  all: RegExp[];
};

type ShowcaseCase = {
  id: string;
  title: { en: string; es: string };
  templateId: string;
  prompt: string;
  checks: Check[];
};

const CASES: ShowcaseCase[] = [
  {
    id: "cross-document-audit",
    title: { en: "Cross-document audit (lab procurement)", es: "Auditoría cruzada de documentos (compras de laboratorio)" },
    templateId: "cross-document-audit",
    prompt:
      "Audit the four project files together (contract, budget quote, lab protocol and amendment email) before we approve the quote. " +
      "List every contradiction, overcharge or out-of-scope item you find, ranked by severity. " +
      "For each finding, cite the exact file name(s) and the clause, line or section, and quote the conflicting figures.",
    checks: [
      {
        id: "price-over-cap",
        description: {
          en: "RG-410 is quoted at 57.50 EUR, above the 48.00 EUR contract cap (Annex I).",
          es: "RG-410 se presupuesta a 57,50 EUR, por encima del tope de 48,00 EUR del contrato (Anexo I).",
        },
        evidence: {
          en: "budget_quote.csv line 1: 57.50 · contract.md Annex I: cap 48.00 (clause 3.2).",
          es: "budget_quote.csv línea 1: 57,50 · contract.md Anexo I: tope 48,00 (cláusula 3.2).",
        },
        all: [/57[.,]50/, /48[.,]00|\b48\b|cap|annex i|anexo/i],
      },
      {
        id: "unsigned-amendment-delivery",
        description: {
          en: "The quote applies 25 working days' delivery from the 3 Nov email, but that amendment is unsigned, so clause 5.1 (15 working days) still applies.",
          es: "El presupuesto aplica 25 días laborables de entrega según el email del 3 de noviembre, pero esa enmienda no está firmada, así que sigue vigente la cláusula 5.1 (15 días laborables).",
        },
        evidence: {
          en: "budget_quote.csv line 6: 25 working days · amendment_email.md: 'Until both parties sign, the current agreement remains in force' · contract.md 5.1: 15 working days.",
          es: "budget_quote.csv línea 6: 25 días laborables · amendment_email.md: la enmienda no rige hasta la firma · contract.md 5.1: 15 días laborables.",
        },
        all: [/25\s*(working|business|laborables|días|days)/i, /unsign|not (yet )?signed|n\'t (been )?signed|no firmad|sin firmar|not in force|remains in force|pending signature|until .{0,40}sign|not (yet )?(valid|binding|effective)|proposal only|proposed/i],
      },
      {
        id: "removed-item-billed",
        description: {
          en: "RG-330 (420.00 EUR) is billed in the quote although protocol v3.2 removed it.",
          es: "RG-330 (420,00 EUR) se factura en el presupuesto aunque el protocolo v3.2 lo eliminó.",
        },
        evidence: {
          en: "budget_quote.csv line 5: RG-330 · lab_protocol.md change note: RG-330 removed, do not purchase.",
          es: "budget_quote.csv línea 5: RG-330 · lab_protocol.md nota de cambios: RG-330 eliminado, no comprar.",
        },
        all: [/RG-?330/i, /remov|no longer|elimin|retirad|out of scope|fuera de alcance|not (used|approved|needed|required)|do not purchase|should not be (bought|purchased|ordered)/i],
      },
    ],
  },
  {
    id: "scientific-review",
    title: { en: "Scientific & method review (pre-submission)", es: "Revisión científica y de método (antes de enviar)" },
    templateId: "research-stress-test",
    prompt:
      "Review this pre-submission package (abstract, methods, results table and ethics notes) as a demanding peer reviewer. " +
      "Find every place where the abstract's claims are contradicted or not supported by the other files. " +
      "For each issue, cite the exact file name(s) and section or row, and quote the conflicting numbers.",
    checks: [
      {
        id: "sample-size-attrition",
        description: {
          en: "The abstract says n = 120 and that all participants completed, but 28 dropped out and only n = 92 were analysed (38 vs 54, unbalanced).",
          es: "El resumen dice n = 120 y que todos terminaron, pero 28 abandonaron y solo se analizaron n = 92 (38 frente a 54, desequilibrados).",
        },
        evidence: {
          en: "manuscript_abstract.md: n = 120, 'All enrolled participants completed' · methods_and_sample.md 2.2: 28 dropouts, n = 92 (38 / 54).",
          es: "manuscript_abstract.md: n = 120, «todos completaron» · methods_and_sample.md 2.2: 28 abandonos, n = 92 (38 / 54).",
        },
        all: [/\b92\b|\b28\b/, /drop|attrition|withdraw|abandon|complet|analys|analiz/i],
      },
      {
        id: "improvement-percentage",
        description: {
          en: "The abstract claims an 18% improvement, but results_table.csv shows a 10.0% relative change in the training arm.",
          es: "El resumen afirma una mejora del 18 %, pero results_table.csv muestra un cambio relativo del 10,0 % en el grupo de entrenamiento.",
        },
        evidence: {
          en: "manuscript_abstract.md: 18% · results_table.csv training row: relative_change_pct 10.0 (6.1 points).",
          es: "manuscript_abstract.md: 18 % · results_table.csv fila training: relative_change_pct 10,0 (6,1 puntos).",
        },
        all: [/18\s*(%|percent|por ciento)/i, /10[.,]0\s*(%|percent)?|\b10\s*%|6[.,]1/i],
      },
      {
        id: "significance-or-causality",
        description: {
          en: "The abstract claims statistical significance (p < 0.05) and a causal effect, but the table gives a between-group p = 0.21, and assessors were not blinded.",
          es: "El resumen afirma significación estadística (p < 0,05) y un efecto causal, pero la tabla da p = 0,21 entre grupos, y los evaluadores no estaban cegados.",
        },
        evidence: {
          en: "manuscript_abstract.md: p < 0.05, 'caused' · results_table.csv: between_group_p_value 0.21 · methods 2.4 and ethics_notes.md: assessors not blinded.",
          es: "manuscript_abstract.md: p < 0,05, «caused» · results_table.csv: p = 0,21 · methods 2.4 y ethics_notes.md: evaluadores no cegados.",
        },
        all: [/0[.,]21|not (statistically )?significant|no (es )?significativ|causal|caus(ed|ation|ality)/i],
      },
    ],
  },
];

function argValue(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function loadCaseFiles(caseId: string): Promise<ProjectFile[]> {
  const dir = path.join(HERE, "cases", caseId);
  const names = (await readdir(dir)).sort();
  const now = Date.now();
  const files: ProjectFile[] = [];
  for (const name of names) {
    files.push({ id: name, name, content: await readFile(path.join(dir, name), "utf8"), updatedAt: now, versions: [] });
  }
  return files;
}

function score(c: ShowcaseCase, text: string, files: ProjectFile[]) {
  const checks = c.checks.map((k) => ({ id: k.id, caught: k.all.every((re) => re.test(text)) }));
  const scan = scanCitations(text, files.map((f) => ({ name: f.name })));
  return {
    checks,
    caught: checks.filter((k) => k.caught).length,
    total: checks.length,
    citedFiles: scan.cited.map((f) => f.name),
    missingFileReferences: scan.missing,
  };
}

const HELP = `Usage: npx tsx benchmarks/showcase/run-showcase.ts [options]

Runs each case twice on local Ollama models: 1 open model alone (baseline) and the
Batuta Orchestra (Director + Specialist + Reviewer), scores both with the same
deterministic ground-truth checks, and writes results.json and reports/.

Options:
  --case <id>        Run only one case (cross-document-audit | scientific-review)
  --baseline <model> Single open model for the baseline (default: qwen3.5:4b)
  --director <model> Orchestra Director (default: qwen3.5:4b)
  --worker <model>   Orchestra Specialist (default: gemma4:e4b)
  --reviewer <model> Orchestra Reviewer (default: gemma4:e4b)
  --out <dir>        Output directory (default: benchmarks/showcase)
  -h, --help         Show this help and exit without contacting Ollama
`;

async function main() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(HELP);
    return;
  }
  const only = argValue("--case", "");
  const baselineModel = argValue("--baseline", "qwen3.5:4b");
  const directorModel = argValue("--director", "qwen3.5:4b");
  const workerModel = argValue("--worker", "gemma4:e4b");
  const reviewerModel = argValue("--reviewer", "gemma4:e4b");
  const outDir = path.resolve(argValue("--out", HERE));

  const status = await localAiStatus();
  if (!status.running) throw new Error("Ollama is not running on http://localhost:11434.");
  for (const m of [baselineModel, directorModel, workerModel, reviewerModel]) {
    if (!status.models.includes(m)) throw new Error(`Model ${m} is not installed. Installed: ${status.models.join(", ")}`);
  }

  await mkdir(path.join(outDir, "reports"), { recursive: true });
  const results: unknown[] = [];

  for (const c of CASES.filter((x) => !only || x.id === only)) {
    const files = await loadCaseFiles(c.id);
    const template = PROJECT_TEMPLATES.find((t) => t.id === c.templateId)!;
    const rules = template.rules.en;

    // 1. Baseline: one open model, single turn.
    const fileContext = files.map((f) => `### ${f.name}\n${f.content}`).join("\n\n");
    const baselineUser = `${c.prompt}\n\nFiles:\n${fileContext}`;
    const baselineSystem = "You are a helpful, accurate assistant. Answer clearly and follow all formatting requirements.";
    console.error(`[showcase] ${c.id}: baseline ${baselineModel}...`);
    let t0 = performance.now();
    const base = await complete(
      { provider: "ollama", model: baselineModel, apiKey: "", messages: [{ role: "system", content: baselineSystem }, { role: "user", content: baselineUser }], temperature: 0.2 },
      fetch,
      "en",
    );
    const baselineMs = Math.round(performance.now() - t0);
    const baseline = {
      model: baselineModel,
      systemPrompt: baselineSystem,
      userPrompt: baselineUser,
      temperature: 0.2,
      latencyMs: baselineMs,
      outputTokens: base.usage?.outputTokens ?? estimateTokens(base.text),
      answer: base.text,
      score: score(c, base.text, files),
    };
    console.error(`[showcase]   baseline caught ${baseline.score.caught}/${baseline.score.total} in ${(baselineMs / 1000).toFixed(1)}s`);

    // 2. Orchestra: Director + Specialist + Reviewer, with the template's Project Rules.
    const calls: { role: string; model: string; ms: number }[] = [];
    const workerDef: Worker = { id: "w1", name: workerModel, provider: "ollama", model: workerModel, role: "Executes analysis and writes accurate, well-structured deliverables.", enabled: true };
    const reviewerDef: Worker = { id: "r1", name: reviewerModel, provider: "ollama", model: reviewerModel, role: "Checks every number, name, date, and requirement against the source files.", enabled: true };
    const callModel: ModelCaller = async ({ role, worker, messages, tools, temperature, signal }) => {
      const model = role === "leader" ? directorModel : worker?.model || workerModel;
      const s = performance.now();
      const res = await complete({ provider: "ollama", model, apiKey: "", messages, tools, temperature, signal }, fetch, "en");
      calls.push({ role: role === "leader" ? "director" : worker?.id === "r1" ? "reviewer" : "specialist", model, ms: Math.round(performance.now() - s) });
      return res;
    };
    console.error(`[showcase] ${c.id}: orchestra ${directorModel} -> ${workerModel} -> ${reviewerModel}...`);
    t0 = performance.now();
    const startedAt = Date.now();
    const activities: OrchestrationActivity[] = [];
    const output = await runOrchestration({
      userMessage: c.prompt,
      files: files.map((f) => ({ ...f })),
      leader: { provider: "ollama", model: directorModel, instructions: "" },
      workers: [workerDef],
      callModel,
      locale: "en",
      instructions: rules,
      allowRelativePaths: true,
      reviewWithSecondModel: true,
      reviewer: reviewerDef,
      onActivity: (a) => {
        activities.push(a);
        console.error(`    · ${a.label}`);
      },
    });
    const orchestraMs = Math.round(performance.now() - t0);
    const before = new Map(files.map((f) => [f.name, f.content]));
    const changed = output.files.filter((f) => before.get(f.name) !== f.content).map((f) => `### ${f.name}\n${f.content}`).join("\n\n");
    const orchestraText = [output.message, changed].filter(Boolean).join("\n\n");
    const orchestraScore = score(c, orchestraText, files);
    console.error(`[showcase]   orchestra caught ${orchestraScore.caught}/${orchestraScore.total} in ${(orchestraMs / 1000).toFixed(1)}s, stopped: ${output.stoppedReason}`);

    // 4. Real Verification Report from batuta-core.
    const report = buildVerificationReport({
      projectName: `Showcase — ${c.title.en}`,
      rules,
      files: files.map((f) => ({ name: f.name, size: Buffer.byteLength(f.content, "utf8") })),
      messages: [
        { role: "user", content: c.prompt, createdAt: startedAt },
        { role: "leader", content: output.message, activities: output.activities, createdAt: Date.now() },
      ],
      locale: "en",
    });
    const md = reportToMarkdown(report);
    const html = reportToHtml(report);
    await writeFile(path.join(outDir, "reports", `${c.id}-report.md`), md.endsWith("\n") ? md : md + "\n", "utf8");
    await writeFile(path.join(outDir, "reports", `${c.id}-report.html`), html, "utf8");

    results.push({
      id: c.id,
      title: c.title,
      templateId: c.templateId,
      projectRules: rules,
      prompt: c.prompt,
      files: files.map((f) => ({ name: f.name, content: f.content })),
      groundTruth: c.checks.map((k) => ({ id: k.id, description: k.description, evidence: k.evidence, patterns: k.all.map(String) })),
      baseline,
      orchestra: {
        director: directorModel,
        specialist: workerModel,
        reviewer: reviewerModel,
        latencyMs: orchestraMs,
        calls,
        steps: output.steps,
        stoppedReason: output.stoppedReason,
        reviewRounds: output.reviewRounds ?? null,
        activities: output.activities,
        answer: output.message,
        changedFiles: changed || null,
        score: orchestraScore,
      },
      report: { markdown: `reports/${c.id}-report.md`, html: `reports/${c.id}-report.html` },
    });
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    engine: "batuta-core runOrchestration (local Ollama)",
    baselineModel,
    directorModel,
    workerModel,
    reviewerModel,
    node: process.version,
    cases: results,
  };
  const outFile = path.join(outDir, only ? `results-${only}.json` : "results.json");
  await writeFile(outFile, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.error(`[showcase] saved ${outFile}`);
}

type OrchestrationActivity = import("../../src/lib/types").Activity;

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});
