import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  PROJECT_TEMPLATES,
  buildContinueGuidancePrompt,
  buildGuidedPrompt,
  findTemplate,
  mergeRules,
  MAX_PROJECT_RULES_CHARS,
  templateText,
} from "@/lib/guided";

import { buildLeaderSystem } from "@/lib/orchestration";
import { translate } from "@/lib/i18n";

const read = (file: string) => readFileSync(path.resolve(__dirname, file), "utf8");
const LOCALES = ["es", "en"] as const;

describe("PROJECT_TEMPLATES", () => {
  it("has the 5 curated templates in the requested order", () => {
    expect(PROJECT_TEMPLATES.map((item) => item.id)).toEqual([
      "decision-committee",
      "cross-document-audit",
      "research-stress-test",
      "blueprint-plan-b",
      "continuity-audit",
    ]);
    expect(templateText(PROJECT_TEMPLATES[0]!, "title", "es")).toBe("Comité de decisión (a favor, en contra y riesgos)");
    expect(templateText(PROJECT_TEMPLATES[0]!, "title", "en")).toBe("Adversarial decision committee (for, against & risks)");
    expect(templateText(PROJECT_TEMPLATES[1]!, "title", "es")).toBe("Auditoría cruzada de varios documentos");
    expect(templateText(PROJECT_TEMPLATES[2]!, "title", "es")).toBe("Revisión científica y de método (antes de publicar o pedir una beca)");
    expect(templateText(PROJECT_TEMPLATES[3]!, "title", "es")).toBe("Arquitectura de proyecto complejo con plan B");
    expect(templateText(PROJECT_TEMPLATES[4]!, "title", "es")).toBe("Auditoría de coherencia en obra larga o expediente");
  });

  it("is complete in ES and EN, with non-empty prompts and multi-line rules, and never says «Próximamente»", () => {
    for (const template of PROJECT_TEMPLATES) {
      for (const locale of LOCALES) {
        for (const field of ["title", "summary", "prompt", "rules"] as const) {
          const text = templateText(template, field, locale);
          expect(text.trim().length, template.id + " " + field + " " + locale).toBeGreaterThan(0);
          expect(text).not.toMatch(/Próximamente|Coming soon/i);
        }
        expect(templateText(template, "summary", locale).length).toBeLessThanOrEqual(160);
        expect(templateText(template, "prompt", locale).length).toBeGreaterThan(80);
        const rules = templateText(template, "rules", locale).split("\n");
        expect(rules.length).toBeGreaterThanOrEqual(3);
        expect(templateText(template, "rules", locale).length).toBeLessThanOrEqual(MAX_PROJECT_RULES_CHARS);
        expect(template.title.es).not.toBe(template.title.en);
      }
    }
  });

  it("makes every template unmistakably multi-AI: roles split across AIs plus a Reviewer", () => {
    for (const template of PROJECT_TEMPLATES) {
      expect(templateText(template, "prompt", "es"), template.id).toMatch(/Reparte el trabajo/);
      expect(templateText(template, "prompt", "es"), template.id).toMatch(/Revisor/);
      expect(templateText(template, "prompt", "en"), template.id).toMatch(/Split the work/);
      expect(templateText(template, "prompt", "en"), template.id).toMatch(/Reviewer/);
    }
  });

  it("finds templates by id", () => {
    expect(findTemplate("blueprint-plan-b")?.id).toBe("blueprint-plan-b");
    expect(findTemplate("nope")).toBeUndefined();
  });
});

describe("mergeRules", () => {
  it("fills empty rules, appends below existing ones, and never destroys what the person wrote", () => {
    expect(mergeRules("", "- a")).toEqual({ text: "- a", mode: "filled" });
    expect(mergeRules(undefined, "- a")).toEqual({ text: "- a", mode: "filled" });
    expect(mergeRules("- mine", "- a")).toEqual({ text: "- mine\n- a", mode: "appended" });
    expect(mergeRules("- mine\n- a", "- a")).toEqual({ text: "- mine\n- a", mode: "already" });
    expect(mergeRules("- mine", "")).toEqual({ text: "- mine", mode: "none" });
  });

  it("respects the project rules limit", () => {
    const long = "x".repeat(MAX_PROJECT_RULES_CHARS - 2);
    expect(mergeRules(long, "- something").text.length).toBeLessThanOrEqual(MAX_PROJECT_RULES_CHARS);
  });
});

describe("buildGuidedPrompt", () => {
  it("builds a clear Spanish instruction from the three answers", () => {
    const prompt = buildGuidedPrompt({ goal: "Saber si dos presupuestos cuadran", format: "Tabla comparativa", constraints: "Lenguaje sencillo", locale: "es" });
    expect(prompt).toContain("Objetivo: Saber si dos presupuestos cuadran");
    expect(prompt).toContain("Resultado que prefiero: Tabla comparativa");
    expect(prompt).toContain("Límites, público o reglas: Lenguaje sencillo");
    expect(prompt).toContain("2 o 3 preguntas cortas");
    expect(prompt).not.toMatch(/Próximamente/i);
  });

  it("builds a clear English instruction and skips empty optional answers", () => {
    const prompt = buildGuidedPrompt({ goal: "Check two quotes", format: "  ", locale: "en" });
    expect(prompt).toContain("Goal: Check two quotes");
    expect(prompt).not.toContain("Result I want");
    expect(prompt).not.toContain("Limits, audience");
    expect(prompt).toContain("2–3 short questions");
  });

  it("returns nothing without a goal", () => {
    expect(buildGuidedPrompt({ goal: "   ", format: "Tabla", locale: "es" })).toBe("");
  });
});

describe("buildContinueGuidancePrompt", () => {
  it("asks the Director for next steps and short questions in both languages", () => {
    const es = buildContinueGuidancePrompt("es");
    expect(es).toContain("Guíame");
    expect(es).toContain("2 o 3 siguientes pasos concretos");
    expect(es).toContain("2 o 3 preguntas cortas");
    const en = buildContinueGuidancePrompt("en");
    expect(en).toContain("guide me");
    expect(en).toContain("2–3 concrete next steps");
    expect(en).toContain("2–3 short questions");
    expect(es).not.toMatch(/Próximamente/i);
  });
});

describe("Director guidance", () => {
  it("tells the Director to guide with questions and next steps in ES and EN", () => {
    const leader = { provider: "openai", model: "gpt-4o-mini", instructions: "" } as Parameters<typeof buildLeaderSystem>[0];
    expect(buildLeaderSystem(leader, [], "es")).toContain("Si la persona te pide que la guíes");
    expect(buildLeaderSystem(leader, [], "en")).toContain("If the person asks you to guide them");
  });
});

describe("guided UI wiring", () => {
  it("adds the empty-state entries and the mid-conversation guide button in LocalApp", () => {
    const panel = read("../components/LocalApp.tsx");
    expect(panel).toContain('data-testid="guided-open-start"');
    expect(panel).toContain('data-testid="guided-open-templates"');
    expect(panel).toContain('data-testid="guided-open-continue"');
    expect(panel).toContain("<GuidedDialog");
    expect(panel).toContain("buildContinueGuidancePrompt(locale)");
    expect(panel).toContain("mergeRules(instructions");
    expect(panel).toContain('t("guidedStartEntry")');
    expect(panel).toContain('t("guidedContinueEntry")');
  });

  it("offers the guided questions and the 5 templates in one dialog", () => {
    const dialog = read("../components/GuidedDialog.tsx");
    for (const id of ["guided-goal", "guided-format", "guided-constraints", "guided-put-in-box", "guided-tab-guided", "guided-tab-templates"]) {
      expect(dialog).toContain('data-testid="' + id + '"');
    }
    expect(dialog).toContain("PROJECT_TEMPLATES.map");
    expect(dialog).toContain("buildGuidedPrompt");
  });

  it("has bilingual labels and keeps «Próximamente» out of the new strings", () => {
    expect(translate("es", "guidedStartEntry")).toBe("¿No sabes cómo empezar? Batuta te guía");
    expect(translate("en", "guidedStartEntry")).toBe("Not sure where to start? Let Batuta guide you");
    expect(translate("es", "guidedContinueEntry")).toBe("¿No sabes cómo seguir? Batuta te guía");
    expect(translate("en", "guidedContinueEntry")).toBe("Not sure how to continue? Let Batuta guide you");
    expect(translate("es", "guidedTemplatesEntry")).toBe("Plantillas");
    expect(translate("en", "guidedTemplatesEntry")).toBe("Templates");
    const keys = [
      "guidedStartEntry", "guidedContinueEntry", "guidedTemplatesEntry", "guidedDialogTitle", "guidedIntro", "guidedGoalLabel",
      "guidedFormatLabel", "guidedConstraintsLabel", "guidedPutInBox", "guidedSendNow", "guidedTemplatesIntro", "guidedNoticeFilled",
      "guidedNoticeAppended", "guidedNoticeAlready", "guidedNoticeBox", "guidedNoticeConstraints",
    ] as const;
    for (const key of keys) {
      for (const locale of LOCALES) {
        expect(translate(locale, key).trim().length).toBeGreaterThan(0);
        expect(translate(locale, key)).not.toMatch(/Próximamente|Coming soon/i);
      }
    }
  });
});
