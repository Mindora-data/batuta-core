import { relTime } from "@/lib/i18n";
import { defaultExecutionSettings } from "@/lib/execution/settings";
import type { Locale } from "@/lib/i18n";
import { uid } from "@/lib/id";
import type { Project, Settings, Worker } from "@/lib/types";

export { relTime };

export const LEADER_INSTRUCTIONS: Record<Locale, string> = {
  es: "Habla de tú, en español, y sé breve. No cierres un archivo hasta que el resultado cumpla lo que pedí.",
  en: "Talk to me in plain English, and keep it short. Don't close a file until the result does what I asked.",
};

const WORKER_COPY: Record<Locale, { writerName: string; writerRole: string; analystName: string; analystRole: string }> = {
  es: {
    writerName: "Claude · Redactor y revisor",
    writerRole: "Redacta y revisa textos en español. Cuida el tono, la claridad y que el resultado cumpla el brief.",
    analystName: "Gemini · Técnico y análisis",
    analystRole: "Analiza, ordena ideas y señala huecos. Cuando hay datos, los resume sin inventar.",
  },
  en: {
    writerName: "Claude · Writer and reviewer",
    writerRole: "Writes and reviews in English. Watches the tone, the clarity, and whether the result matches the brief.",
    analystName: "Gemini · Technical analysis",
    analystRole: "Analyzes, organizes ideas, and points out gaps. When there is data, summarizes it without inventing.",
  },
};

export function providerLabel(provider: string): string {
  if (provider === "openai") return "OpenAI";
  if (provider === "anthropic") return "Anthropic";
  if (provider === "gemini") return "Gemini";
  if (provider === "openrouter") return "OpenRouter";
  if (provider === "qwen") return "Qwen";
  if (provider === "deepseek") return "DeepSeek";
  if (provider === "mistral") return "Mistral";
  if (provider === "xai") return "xAI";
  if (provider === "groq") return "Groq";
  if (provider === "custom") return "Custom";
  if (provider === "ollama") return "Ollama";
  return provider;
}

/** «qwen3.5:9b» → «Qwen 3.5 9B», «gemma4:e4b» → «Gemma 4 E4B». */
export function localModelLabel(model: string): string {
  const [base = model, tag = ""] = model.split(":");
  const name = base
    .replace(/^([a-z]+)(\d)/i, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
  const size = tag && tag !== "latest" ? " " + tag.toUpperCase() : "";
  return (name + size).trim();
}

/** What a person sees for an AI: «Claude», or «Qwen 3.5 9B» for a model on their own computer (never just «Ollama»). */
export function aiName(provider: string, model?: string): string {
  if (provider === "ollama" && model) return localModelLabel(model);
  return shortProviderName(provider);
}

/** Short name for live status, such as "Revisando con Claude…". */
export function shortProviderName(provider: string): string {
  if (provider === "anthropic") return "Claude";
  if (provider === "openai") return "GPT";
  if (provider === "gemini") return "Gemini";
  if (provider === "xai") return "Grok";
  if (provider === "groq") return "Groq";
  if (provider === "deepseek") return "DeepSeek";
  if (provider === "mistral") return "Mistral";
  if (provider === "qwen") return "Qwen";
  if (provider === "openrouter") return "OpenRouter";
  return providerLabel(provider);
}

export function defaultWorkers(locale: Locale = "es"): Worker[] {
  const copy = WORKER_COPY[locale];
  return [
    {
      id: "w-redactor",
      name: copy.writerName,
      provider: "anthropic",
      model: "claude-sonnet-4-20250514",
      role: copy.writerRole,
      enabled: true,
    },
    {
      id: "w-tecnico",
      name: copy.analystName,
      provider: "gemini",
      model: "gemini-2.5-pro",
      role: copy.analystRole,
      enabled: true,
    },
  ];
}

export function defaultSettings(locale: Locale = "es"): Settings {
  return {
    leader: {
      provider: "openai",
      model: "gpt-4.1",
      instructions: LEADER_INSTRUCTIONS[locale],
    },
    workers: defaultWorkers(locale),
    accounts: [],
    publishEnabled: false,
    billingMode: "byok",
    billingChoice: "auto",
    budgetTier: "equilibrado",
    teamMode: "preset",
    reviewWithSecondModel: false,
    savedRepos: [],
    localFolders: [],
  };
}

export function localizeDefaults(settings: Settings, locale: Locale): Settings {
  const other: Locale = locale === "en" ? "es" : "en";
  const from = WORKER_COPY[other];
  const to = WORKER_COPY[locale];
  let changed = false;
  const instructions =
    settings.leader.instructions === LEADER_INSTRUCTIONS[other] ? LEADER_INSTRUCTIONS[locale] : settings.leader.instructions;
  if (instructions !== settings.leader.instructions) changed = true;
  const workers = settings.workers.map((worker) => {
    if (worker.id === "w-redactor" && worker.name === from.writerName && worker.role === from.writerRole) {
      changed = true;
      return { ...worker, name: to.writerName, role: to.writerRole };
    }
    if (worker.id === "w-tecnico" && worker.name === from.analystName && worker.role === from.analystRole) {
      changed = true;
      return { ...worker, name: to.analystName, role: to.analystRole };
    }
    return worker;
  });
  if (!changed) return settings;
  return { ...settings, leader: { ...settings.leader, instructions }, workers };
}

export const BRIEF = `# Brief

Queremos una landing para una cafetería de barrio llamada **Luna Tostada**.

- Tono cercano, en español, de tú.
- Destacar el café de especialidad y el horario (8:00–19:00).
- Una frase corta de portada y tres razones para venir.
`;

export const DRAFT = `# Luna Tostada

Vendemos café. Abrimos por la mañana.

Ven cuando quieras.
`;

export const DEFAULT_PROJECT_ID = "proj-mio";
export const DEFAULT_PROJECT_NAMES: Record<Locale, string> = { es: "Mi proyecto", en: "My project" };

/** The starter project follows the language until the person renames it. */
export function localizeDefaultProjects<T extends { id: string; name: string }>(projects: T[], locale: Locale): T[] {
  const target = DEFAULT_PROJECT_NAMES[locale];
  let changed = false;
  const next = projects.map((project) => {
    if (project.id !== DEFAULT_PROJECT_ID || project.name === target) return project;
    if (!Object.values(DEFAULT_PROJECT_NAMES).includes(project.name)) return project;
    changed = true;
    return { ...project, name: target };
  });
  return changed ? next : projects;
}

/** True while the untouched example files are still in the project, so the UI can explain them. */
export function hasSampleFiles(project: { files: { name: string; content: string }[] }): boolean {
  return project.files.some((file) => (file.name === "brief.md" && file.content === BRIEF) || (file.name === "borrador.md" && file.content === DRAFT));
}

export function createDefaultProject(now = Date.now(), locale: Locale = "es"): Project {
  return {
    id: DEFAULT_PROJECT_ID,
    name: DEFAULT_PROJECT_NAMES[locale],
    createdAt: now,
    instructions: "",
    costs: [],
    repoName: "",
    execution: defaultExecutionSettings(),
    files: [
      {
        id: "file-brief",
        name: "brief.md",
        content: BRIEF,
        updatedAt: now,
        versions: [],
      },
      {
        id: "file-borrador",
        name: "borrador.md",
        content: DRAFT,
        updatedAt: now,
        versions: [],
      },
    ],
  };
}

export function blankProject(name: string, now = Date.now(), locale: Locale = "es"): Project {
  const title = locale === "en" ? "Untitled" : "Sin título";
  const body =
    locale === "en" ? "# Notes\n\nWrite here what the team should know.\n" : "# Notas\n\nEscribe aquí lo que el equipo debe saber.\n";
  return {
    id: uid("proj"),
    name: name.trim() || title,
    createdAt: now,
    instructions: "",
    costs: [],
    repoName: "",
    execution: defaultExecutionSettings(),
    files: [
      {
        id: uid("file"),
        name: "notas.md",
        content: body,
        updatedAt: now,
        versions: [],
      },
    ],
  };
}

export const SUGGESTIONS = [
  { id: "plan", key: "suggestionPlan" },
  { id: "summary", key: "suggestionSummary" },
  { id: "improve", key: "suggestionImprove" },
] as const;
