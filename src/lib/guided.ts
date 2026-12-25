import type { Locale } from "@/lib/i18n";

/** Ceiling for the project instructions that templates and guided mode add to. */
export const MAX_PROJECT_RULES_CHARS = 2_000;

function sanitizeProjectRules(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n?/g, "\n").trim();
}

/** Text written in both interface languages. */
export type Bilingual = { es: string; en: string };

export type ProjectTemplateId =
  | "decision-committee"
  | "cross-document-audit"
  | "research-stress-test"
  | "blueprint-plan-b"
  | "continuity-audit";

/** A ready-made project: a starter instruction plus tailored «Reglas del proyecto». */
export type ProjectTemplate = {
  id: ProjectTemplateId;
  title: Bilingual;
  summary: Bilingual;
  prompt: Bilingual;
  rules: Bilingual;
};

/**
 * Complex, orchestra-worthy projects: each one splits the work between several AIs
 * (one analyzes or drafts, another challenges or cross-checks, a Reviewer verifies)
 * so they show what a team of AIs can do that a single AI alone cannot do reliably.
 */
export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: "decision-committee",
    title: { es: "Comité de decisión (a favor, en contra y riesgos)", en: "Adversarial decision committee (for, against & risks)" },
    summary: {
      es: "Una IA defiende la decisión, otra la ataca y otra revisa cifras; el Director te da una decisión clara.",
      en: "One AI argues for the decision, another attacks it, another checks the numbers; the Director gives a clear verdict.",
    },
    prompt: {
      es: "Tengo que tomar una decisión importante (una inversión, un lanzamiento, un cambio de rumbo o una apuesta de investigación) y quiero que la examine un comité de varias IA. Reparte el trabajo así: una IA construye el caso más fuerte A FAVOR; otra actúa como escéptica implacable y busca EN CONTRA los riesgos ocultos y los supuestos débiles; otra comprueba las CIFRAS, los costes y las condiciones que debo cumplir. Después, un Revisor comprueba que ningún argumento se apoye en datos inventados. Como Director, entrégame una tabla de decisión con las opciones, lo mejor y lo peor de cada una, los riesgos principales y condiciones claras de sí o no. Si te falta información sobre mi decisión, pídemela con 2 o 3 preguntas cortas antes de empezar.",
      en: "I have to make an important decision (an investment, a launch, a change of direction, or a research bet) and I want a committee of several AIs to examine it. Split the work like this: one AI builds the strongest case FOR; another acts as a ruthless skeptic and argues AGAINST, hunting hidden risks and weak assumptions; another checks the NUMBERS, costs, and conditions I must meet. Then a Reviewer checks that no argument relies on invented data. As Director, give me a decision table with the options, the best and worst of each, the main risks, and clear go/no-go conditions. If you need more information about my decision, ask me 2 or 3 short questions before starting.",
    },
    rules: {
      es: "- Presenta siempre los argumentos a favor y en contra con la misma seriedad.\n- Cada dato o cifra debe indicar de dónde sale; si es una estimación, dilo.\n- No inventes datos, precios ni probabilidades.\n- Señala los supuestos clave y qué pasaría si fueran falsos.\n- Termina con una recomendación clara y las condiciones para seguir adelante o parar.",
      en: "- Always present the arguments for and against with equal seriousness.\n- Every fact or figure must say where it comes from; if it is an estimate, say so.\n- Don't invent data, prices, or probabilities.\n- Point out the key assumptions and what would happen if they were wrong.\n- Finish with a clear recommendation and the conditions to go ahead or stop.",
    },
  },
  {
    id: "cross-document-audit",
    title: { es: "Auditoría cruzada de varios documentos", en: "Cross-document forensic audit" },
    summary: {
      es: "Cruza contratos, presupuestos o informes a la vez para descubrir contradicciones y riesgos ocultos.",
      en: "Cross-checks contracts, budgets, or reports at once to uncover contradictions and hidden risks.",
    },
    prompt: {
      es: "Audita a la vez todos los documentos que he subido (contratos, presupuestos, especificaciones o informes) para descubrir lo que no se ve leyéndolos por separado. Reparte el trabajo así: una IA extrae de cada archivo los datos clave (cifras, fechas, cláusulas, condiciones y responsables); otra cruza esos datos entre archivos y busca contradicciones, cláusulas que faltan, cifras que no cuadran y riesgos que nadie menciona; y un Revisor comprueba cada hallazgo contra el archivo original antes de informarme. Entrégame una tabla de hallazgos ordenada por gravedad, con el archivo y la parte exacta de cada uno, y una lista de lo que debo revisar o reclamar primero.",
      en: "Audit all the documents I uploaded (contracts, budgets, specs, or reports) at once to uncover what you can't see by reading them separately. Split the work like this: one AI extracts the key facts from each file (figures, dates, clauses, conditions, and owners); another cross-checks those facts across files and looks for contradictions, missing clauses, numbers that don't add up, and risks nobody mentions; and a Reviewer checks every finding against the original file before reporting to me. Give me a table of findings ranked by severity, with the exact file and part for each one, and a list of what I should review or raise first.",
    },
    rules: {
      es: "- Cita siempre el archivo y la sección, cláusula o página de cada hallazgo.\n- Compara los documentos entre sí, no solo cada uno por separado.\n- No inventes datos: si algo no aparece en los documentos, dilo claramente.\n- Separa hechos comprobados de interpretaciones.\n- Ordena los hallazgos por gravedad: primero lo crítico.",
      en: "- Always cite the file and the section, clause, or page for each finding.\n- Compare the documents against each other, not just each one on its own.\n- Don't invent data: if something is not in the documents, say so clearly.\n- Keep verified facts separate from interpretations.\n- Rank findings by severity: critical first.",
    },
  },
  {
    id: "research-stress-test",
    title: { es: "Revisión científica y de método (antes de publicar o pedir una beca)", en: "Scientific & methodology stress-test (pre-submission / grant)" },
    summary: {
      es: "Pone a prueba papers, protocolos o datos antes de enviarlos: separa evidencia de supuestos y busca fallos.",
      en: "Stress-tests papers, protocols, or data before submission: separates evidence from assumptions and finds gaps.",
    },
    prompt: {
      es: "Quiero poner a prueba una investigación antes de enviarla a revisión o pedir financiación. Usa los papers, protocolos o datos que he subido. Reparte el trabajo así: una IA resume qué se afirma y qué evidencia lo sostiene; otra revisa el método (tamaño de la muestra, controles, análisis y limitaciones); otra actúa como revisor exigente y busca contraargumentos, explicaciones alternativas y afirmaciones más fuertes que los datos. Compara también las fuentes entre sí para ver dónde coinciden y dónde se contradicen. Un Revisor comprueba que cada afirmación lleve su cita exacta. Entrégame qué está bien demostrado, qué es débil o supuesto, los huecos de método y cómo reforzarlos antes de enviar.",
      en: "I want to stress-test a piece of research before sending it for review or applying for funding. Use the papers, protocols, or data I uploaded. Split the work like this: one AI summarizes what is claimed and what evidence supports it; another reviews the method (sample size, controls, analysis, and limitations); another acts as a demanding reviewer and looks for counter-arguments, alternative explanations, and claims stronger than the data. Also compare the sources with each other to see where they agree and where they contradict each other. A Reviewer checks that every claim carries its exact citation. Give me what is well proven, what is weak or assumed, the methodology gaps, and how to strengthen them before submission.",
    },
    rules: {
      es: "- Cada afirmación debe llevar su cita: archivo y sección, página o tabla.\n- Distingue entre lo demostrado, lo sugerido y lo supuesto.\n- No inventes referencias, cifras ni resultados.\n- Señala el tamaño de la muestra, el método y las limitaciones cuando aparezcan.\n- Si las fuentes no bastan para concluir algo, dilo.",
      en: "- Every claim must carry its citation: file and section, page, or table.\n- Distinguish what is proven, what is suggested, and what is assumed.\n- Don't invent references, figures, or results.\n- Note sample size, method, and limitations when they appear.\n- If the sources are not enough to conclude something, say so.",
    },
  },
  {
    id: "blueprint-plan-b",
    title: { es: "Arquitectura de proyecto complejo con plan B", en: "Complex project blueprint with stress-tested Plan B" },
    summary: {
      es: "Una IA diseña el plan por fases, otra intenta romperlo y el Director entrega una hoja de ruta con plan B.",
      en: "One AI designs the phased plan, another tries to break it, and the Director delivers a roadmap with a Plan B.",
    },
    prompt: {
      es: "Ayúdame a convertir un objetivo ambicioso en un plan sólido. Reparte el trabajo así: una IA diseña el plan por fases, con dependencias, hitos, responsables y recursos; otra intenta romperlo buscando qué puede fallar, costes ocultos, cuellos de botella y trampas de plazos; y un Revisor comprueba que el plan final responda a cada riesgo encontrado. Como Director, entrégame una hoja de ruta por fases, una tabla de riesgos con su probabilidad, su impacto y cómo reducirlos, y un plan B para los puntos más frágiles. Si te falta algún dato importante sobre el objetivo, los plazos o los recursos, pregúntamelo antes.",
      en: "Help me turn an ambitious goal into a solid plan. Split the work like this: one AI designs the plan by phases, with dependencies, milestones, owners, and resources; another tries to break it by finding what could fail, hidden costs, bottlenecks, and timeline traps; and a Reviewer checks that the final plan answers every risk found. As Director, give me a roadmap by phases, a risk table with likelihood, impact, and how to reduce each risk, and a Plan B for the most fragile points. If you are missing an important detail about the goal, deadlines, or resources, ask me first.",
    },
    rules: {
      es: "- Organiza el plan por fases, con tareas concretas, dependencias y un orden claro.\n- Incluye siempre riesgos, cómo reducirlos y un plan B para los más graves.\n- Sé realista con plazos, costes y recursos; señala los supuestos.\n- Usa tablas o listas de comprobación que se puedan marcar.\n- Termina con los próximos 3 pasos a dar.",
      en: "- Organize the plan by phases, with concrete tasks, dependencies, and a clear order.\n- Always include risks, how to reduce them, and a Plan B for the most serious ones.\n- Be realistic about deadlines, costs, and resources; point out assumptions.\n- Use tables or checklists that can be ticked off.\n- Finish with the next 3 steps to take.",
    },
  },
  {
    id: "continuity-audit",
    title: { es: "Auditoría de coherencia en obra larga o expediente", en: "Deep continuity audit for a long manuscript or dossier" },
    summary: {
      es: "Revisa un libro, tesis o expediente largo por ángulos: estructura, continuidad de datos y reescrituras.",
      en: "Audits a long book, thesis, or dossier by angle: structure, data continuity, and rewrites.",
    },
    prompt: {
      es: "Audita la obra larga que he subido (un libro de varios capítulos, una tesis o un expediente con muchos archivos) para encontrar fallos que se escapan leyendo de principio a fin. Reparte el trabajo por ángulos: una IA revisa la ESTRUCTURA y el ritmo (qué sobra, qué falta y qué está desordenado); otra revisa la CONTINUIDAD (contradicciones en fechas, datos, nombres, personajes o argumentos, y cambios de tono); otra propone REESCRITURAS concretas para los puntos más débiles. Un Revisor comprueba que cada problema señalado exista de verdad en el texto. Entrégame los problemas por capítulo o archivo, ordenados por importancia, con su propuesta de solución, y una lista priorizada de cambios.",
      en: "Audit the long work I uploaded (a multi-chapter book, a thesis, or a dossier with many files) to find flaws that slip through when reading from start to finish. Split the work by angle: one AI reviews STRUCTURE and pacing (what is redundant, missing, or out of order); another reviews CONTINUITY (contradictions in dates, facts, names, characters, or arguments, and tone drift); another proposes concrete REWRITES for the weakest points. A Reviewer checks that every problem raised really exists in the text. Give me the problems by chapter or file, ranked by importance, with a proposed fix for each, and a prioritized list of changes.",
    },
    rules: {
      es: "- Indica siempre el capítulo, archivo o parte de cada problema.\n- Respeta la voz y el estilo del autor: propón mejoras sin cambiar su forma de escribir.\n- Da propuestas concretas de solución, no solo críticas generales.\n- No cambies la trama, los datos ni las ideas salvo que se pida.\n- Empieza por lo que funciona antes de señalar lo que mejorar.",
      en: "- Always name the chapter, file, or part for each problem.\n- Respect the author's voice and style: suggest improvements without changing how they write.\n- Give concrete proposed fixes, not just general criticism.\n- Don't change the plot, facts, or ideas unless asked.\n- Start with what works before pointing out what to improve.",
    },
  },
];

export function findTemplate(id: string): ProjectTemplate | undefined {
  return PROJECT_TEMPLATES.find((item) => item.id === id);
}

export function templateText(template: ProjectTemplate, field: "title" | "summary" | "prompt" | "rules", locale: Locale): string {
  return template[field][locale === "en" ? "en" : "es"];
}

export type RuleMergeMode = "filled" | "appended" | "already" | "none";

/**
 * Adds rules without destroying the ones the person already wrote:
 * empty rules are filled, existing ones get the new rules appended below, and duplicates are skipped.
 */
export function mergeRules(existing: string | undefined, addition: string | undefined): { text: string; mode: RuleMergeMode } {
  const current = sanitizeProjectRules(existing);
  const extra = sanitizeProjectRules(addition);
  if (!extra) return { text: current, mode: "none" };
  if (!current) return { text: extra.slice(0, MAX_PROJECT_RULES_CHARS), mode: "filled" };
  if (current.includes(extra)) return { text: current, mode: "already" };
  const joined = current + "\n" + extra;
  // Never cut what the person already wrote, even if it is longer than the ceiling.
  if (current.length >= MAX_PROJECT_RULES_CHARS) return { text: current, mode: "none" };
  return { text: joined.slice(0, MAX_PROJECT_RULES_CHARS), mode: "appended" };
}

export type GuidedAnswers = {
  goal: string;
  format?: string;
  constraints?: string;
  locale: Locale;
};

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\r\n?/g, "\n").trim();
}

/** Turns 2–3 plain answers into a clear instruction for the Director. Empty when there is no goal. */
export function buildGuidedPrompt({ goal, format, constraints, locale }: GuidedAnswers): string {
  const what = clean(goal);
  if (!what) return "";
  const result = clean(format);
  const limits = clean(constraints);
  if (locale === "en") {
    const lines = ["I need help with this:", "", "Goal: " + what];
    if (result) lines.push("Result I want: " + result);
    if (limits) lines.push("Limits, audience, or rules: " + limits);
    lines.push(
      "",
      "Please propose a short plan and do the work step by step. If something important is missing, ask me 2–3 short questions before starting.",
    );
    return lines.join("\n");
  }
  const lines = ["Necesito ayuda con esto:", "", "Objetivo: " + what];
  if (result) lines.push("Resultado que prefiero: " + result);
  if (limits) lines.push("Límites, público o reglas: " + limits);
  lines.push(
    "",
    "Propón un plan breve y haz el trabajo paso a paso. Si falta algún dato importante, hazme 2 o 3 preguntas cortas antes de empezar.",
  );
  return lines.join("\n");
}

/** Message sent to the Director when the person asks Batuta to guide them mid-conversation. */
export function buildContinueGuidancePrompt(locale: Locale): string {
  if (locale === "en") {
    return "I'm not sure how to continue. Please guide me: review what we've done so far and the project files, and suggest 2–3 concrete next steps (numbered) plus 2–3 short questions to clarify what I need. Don't start the heavy work yet; I'll pick one option.";
  }
  return "No sé muy bien cómo seguir. Guíame, por favor: revisa lo que hemos hecho hasta ahora y los archivos del proyecto, y propón 2 o 3 siguientes pasos concretos (numerados) y 2 o 3 preguntas cortas para aclarar lo que necesito. No empieces todavía el trabajo grande; yo elegiré una opción.";
}
