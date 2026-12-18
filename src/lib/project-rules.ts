import type { Locale } from "@/lib/i18n";

/** Rules a repository writes for coding agents. Read in this order. */
export const RULE_FILE_PATHS = ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md", ".cursorrules", "GEMINI.md"] as const;

export const MAX_RULE_FILE_CHARS = 8_000;
export const MAX_RULES_CHARS = 14_000;

type RuleSource = { name: string; content?: string };

function findRuleFile(files: RuleSource[], path: string): RuleSource | undefined {
  const wanted = path.toLowerCase();
  return files.find((file) => file.name.toLowerCase() === wanted && typeof file.content === "string");
}

/** CLAUDE.md often only says "@AGENTS.md". Those lines point to a file already included. */
function withoutImports(content: string, included: Set<string>): string {
  return content
    .split("\n")
    .filter((line) => {
      const match = /^\s*@([A-Za-z0-9._/-]+)\s*$/.exec(line);
      return !(match && included.has(match[1]!.toLowerCase()));
    })
    .join("\n")
    .trim();
}

export type ProjectRules = { sources: string[]; text: string; truncated: boolean };

/** Root rule files from the project files, ready to go into the Director's instructions. */
export function collectProjectRules(files: RuleSource[]): ProjectRules | null {
  const included = new Set<string>();
  const parts: { name: string; body: string }[] = [];
  let truncated = false;
  for (const path of RULE_FILE_PATHS) {
    const file = findRuleFile(files, path);
    if (!file || typeof file.content !== "string") continue;
    included.add(file.name.toLowerCase());
  }
  let total = 0;
  for (const path of RULE_FILE_PATHS) {
    const file = findRuleFile(files, path);
    if (!file || typeof file.content !== "string") continue;
    let body = withoutImports(file.content, included);
    if (!body) continue;
    if (body.length > MAX_RULE_FILE_CHARS) {
      body = body.slice(0, MAX_RULE_FILE_CHARS).trimEnd() + "\n…";
      truncated = true;
    }
    if (total + body.length > MAX_RULES_CHARS) {
      truncated = true;
      break;
    }
    total += body.length;
    parts.push({ name: file.name, body });
  }
  if (parts.length === 0) return null;
  return {
    sources: parts.map((part) => part.name),
    text: parts.map((part) => "### " + part.name + "\n" + part.body).join("\n\n"),
    truncated,
  };
}

export function projectRulesBlock(locale: Locale, files: RuleSource[]): string {
  const rules = collectProjectRules(files);
  if (!rules) return "";
  const cut = rules.truncated ? (locale === "en" ? "\n(Cut to fit. Read the file for the rest.)" : "\n(Recortado. Lee el archivo para ver el resto.)") : "";
  if (locale === "en") {
    return "Repository rules (" + rules.sources.join(", ") + "). The repository owner wrote them for anyone changing this code. Follow them unless the person asks otherwise in this chat:\n" + rules.text + cut;
  }
  return "Reglas del repositorio (" + rules.sources.join(", ") + "). Las escribió el dueño del repositorio para quien cambie este código. Síguelas salvo que la persona pida otra cosa en este chat:\n" + rules.text + cut;
}
