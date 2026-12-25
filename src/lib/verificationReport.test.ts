import { describe, expect, it } from "vitest";
import { buildVerificationReport, type ReportMessage,  escapeHtml, reportFileName, reportSummaryText, reportToHtml, reportToMarkdown } from "@/lib/verificationReport";

const T0 = new Date(2026, 11, 23, 10, 30).getTime();

const messages: ReportMessage[] = [
  { id: "u1", role: "user", content: "Cruza el contrato y el presupuesto y dime si hay contradicciones.", createdAt: T0 },
  {
    id: "a1",
    role: "leader",
    createdAt: T0 + 1000,
    content: "El contrato <b>dice</b> 1.200 € (contrato.pdf, p. 4) pero el presupuesto indica 1.350 € en `Presupuesto final.xlsx`.",
    activities: [
      { id: "s1", kind: "read_file", label: "Director leyó", filename: "contrato.pdf" },
      { id: "s2", kind: "delegate", label: "Delegó a Claude", detail: "Compara importes" },
      { id: "s3", kind: "revision", label: "Revisando con GPT…" },
      { id: "s4", kind: "decision", label: "El Revisor pide cambios", detail: "Falta citar la tabla 2" },
    ],
  },
];

const base = {
  projectName: "Auditoría laboratorio",
  rules: "- Cita siempre la fuente\n- No inventes cifras",
  files: [{ name: "contrato.pdf" }, { name: "Presupuesto final.xlsx" }, { name: "notas.md" }],
  messages,
  generatedAt: T0,
};

describe("buildVerificationReport", () => {
  it("collects requests, rules, files, cited sources and the trace (ES)", () => {
    const report = buildVerificationReport({ ...base, locale: "es" });
    expect(report.requests).toHaveLength(1);
    expect(report.rules).toContain("No inventes cifras");
    expect(report.citedFiles.map((item) => item.name)).toEqual(["contrato.pdf", "Presupuesto final.xlsx"]);
    expect(report.files.find((file) => file.name === "notas.md")?.cited).toBe(false);
    expect(report.files.find((file) => file.name === "contrato.pdf")?.hints).toEqual(["p. 4"]);
    expect(report.turns).toHaveLength(1);
    expect(report.turns[0]!.steps.map((step) => step.kind)).toEqual(["read", "delegate", "review", "decision"]);
    expect(report.turns[0]!.steps[1]!.who).toBe("Claude");
    expect(report.turns[0]!.steps[2]!.who).toBe("GPT");
    expect(report.reviewCount).toBe(1);
    expect(report.hasReviewer).toBe(true);
    expect(report.stepCount).toBe(4);
  });

  it("handles empty rules, no files and direct answers without steps (EN)", () => {
    const report = buildVerificationReport({
      projectName: "",
      files: [],
      locale: "en",
      generatedAt: T0,
      messages: [
        { id: "u", role: "user", content: "Summarize", createdAt: T0 },
        { id: "a", role: "leader", content: "Here is the summary.", createdAt: T0 },
      ],
    });
    expect(report.projectName).toBe("Untitled project");
    const md = reportToMarkdown(report);
    expect(md).toContain("This project had no written rules.");
    expect(md).toContain("This project had no files.");
    expect(md).toContain("replied directly");
    expect(md).toContain("No review steps are recorded");
    const html = reportToHtml(report);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("Verification report");
  });

  it("groups several turns and keeps answers before any request honest", () => {
    const report = buildVerificationReport({
      ...base,
      locale: "es",
      messages: [
        { id: "a0", role: "leader", content: "Hola", createdAt: T0 },
        ...messages,
        { id: "u2", role: "user", content: "¿Y la fecha?", createdAt: T0 },
      ],
    });
    expect(report.turns.map((turn) => turn.number)).toEqual([1, 2, 3]);
    expect(report.turns[2]!.answers).toHaveLength(0);
    expect(reportToMarkdown(report)).toContain("Todavía no hay respuesta a este encargo.");
  });

  it("marks answers saved without a second check", () => {
    const report = buildVerificationReport({
      ...base,
      locale: "es",
      messages: [messages[0]!, { ...messages[1]!, unchecked: true }],
    });
    expect(report.uncheckedAnswers).toBe(1);
    expect(reportToMarkdown(report)).toContain("sin que una segunda IA los revisara");
  });
});

describe("reportToMarkdown", () => {
  it("has all sections in order with plain headings (ES)", () => {
    const md = reportToMarkdown(buildVerificationReport({ ...base, locale: "es" }));
    const order = [
      "# Informe de verificación",
      "## 1. Encargo",
      "## 2. Reglas del proyecto aplicadas",
      "## 3. Archivos del proyecto y fuentes citadas",
      "## 4. Qué hizo la orquesta, paso a paso",
      "## 5. Resultado final",
    ];
    let last = -1;
    for (const heading of order) {
      const at = md.indexOf(heading);
      expect(at).toBeGreaterThan(last);
      last = at;
    }
    expect(md).toContain("contrato.pdf — citado en las respuestas (p. 4)");
    expect(md).toContain("notas.md — no citado en las respuestas");
    expect(md).toContain("**Revisor** · Revisando con GPT…");
    expect(md).toContain("> Falta citar la tabla 2");
    expect(md).toContain("Preparado con Batuta");
  });

  it("uses a longer fence when the content contains code fences", () => {
    const report = buildVerificationReport({
      ...base,
      locale: "en",
      messages: [{ id: "u", role: "user", content: "Check ```code``` here", createdAt: T0 }],
    });
    expect(reportToMarkdown(report)).toContain("````text\nCheck ```code``` here\n````");
  });
});

describe("reportToHtml", () => {
  it("escapes HTML from answers, requests and file names", () => {
    const report = buildVerificationReport({
      ...base,
      locale: "es",
      projectName: "<script>alert(1)</script>",
      files: [{ name: "<img src=x>.pdf" }],
      messages: [
        { id: "u", role: "user", content: "<iframe src=evil>", createdAt: T0 },
        { id: "a", role: "leader", content: "<script>bad()</script> & \"quotes\"", createdAt: T0 },
      ],
    });
    const html = reportToHtml(report);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<script>bad()");
    expect(html).not.toContain("<iframe");
    expect(html).toContain("&lt;script&gt;bad()&lt;/script&gt; &amp; &quot;quotes&quot;");
    expect(html).toContain("&lt;img src=x&gt;.pdf");
  });

  it("is standalone, black and white, and can open the print dialog", () => {
    const report = buildVerificationReport({ ...base, locale: "es" });
    const plain = reportToHtml(report);
    expect(plain.startsWith("<!doctype html>")).toBe(true);
    expect(plain).not.toMatch(/https?:\/\//);
    expect(plain).toContain("Imprimir / Guardar PDF");
    expect(plain).toContain("@media print");
    const print = reportToHtml(report, { autoPrint: true });
    expect(print).toContain("window.print()");
    expect(print).not.toContain("<button");
  });

  it("escapeHtml handles the five special characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("file names and summary", () => {
  it("builds clean download names", () => {
    const es = buildVerificationReport({ ...base, locale: "es" });
    expect(reportFileName(es, "md")).toBe("informe-verificacion-auditoria-laboratorio-2026-12-23.md");
    const en = buildVerificationReport({ ...base, locale: "en" });
    expect(reportFileName(en, "html")).toBe("verification-report-auditoria-laboratorio-2026-12-23.html");
  });

  it("summarizes counts for copying", () => {
    const summary = reportSummaryText(buildVerificationReport({ ...base, locale: "es" }));
    expect(summary).toContain("Fuentes citadas: contrato.pdf, Presupuesto final.xlsx");
    expect(summary).toContain("paso a paso: 4");
  });
});
