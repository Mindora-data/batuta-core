import type { GithubRepoLink, ProjectFile } from "@/lib/types";
import type { Locale } from "@/lib/i18n";
import type { CodeMatch, SearchRepo } from "@/lib/repo-tools";
import { isReadableRepoPath } from "@/lib/workspaces";

/**
 * Several GitHub repos in one project, for example «servidor» (backend) and «app» (mobile).
 * The first linked repo stays in project.githubRepo and its files keep plain paths, so
 * single-repo projects work exactly as before. Each extra repo has a short name, and its
 * files are stored as "<name>:<path>", for example "app:services/adn.ts".
 */

export const MAX_EXTRA_REPOS = 3;
const ALIAS_RE = /^[a-z][a-z0-9-]{0,19}$/;

export type RepoTarget = { alias: string; link: GithubRepoLink; primary: boolean };

export type MultiRepoTools = {
  /** Short names of every repo, primary first. */
  aliases: string[];
  /** "servidor:lib/a.ts" → "lib/a.ts" for the primary repo; extra repo paths keep their prefix. */
  canonicalPath: (path: string) => string;
  /** "owner/repo" per short name. */
  labels?: Record<string, string>;
};

type RepoProject = { githubRepo?: GithubRepoLink; extraRepos?: GithubRepoLink[] };

/** Lowercase, no accents, spaces as dashes. Null when it cannot be a short name. */
export function cleanRepoAlias(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20);
  return ALIAS_RE.test(value) ? value : null;
}

/** A short name from the repo name, used when the person did not pick one. */
export function defaultRepoAlias(repo: string): string {
  return cleanRepoAlias(repo) ?? "repo";
}

export function primaryRepoAlias(link: GithubRepoLink): string {
  return cleanRepoAlias(link.alias) ?? defaultRepoAlias(link.repo);
}

export function isMultiRepo(project: RepoProject): boolean {
  return Boolean(project.githubRepo && project.extraRepos && project.extraRepos.length > 0);
}

/** Every linked repo with its short name, primary first. Empty when no repo is linked. */
export function projectRepos(project: RepoProject): RepoTarget[] {
  if (!project.githubRepo) return [];
  const targets: RepoTarget[] = [{ alias: primaryRepoAlias(project.githubRepo), link: project.githubRepo, primary: true }];
  for (const link of project.extraRepos ?? []) {
    const alias = cleanRepoAlias(link.alias);
    if (!alias || targets.some((item) => item.alias === alias)) continue;
    targets.push({ alias, link, primary: false });
    if (targets.length > MAX_EXTRA_REPOS) break;
  }
  return targets;
}

export function prefixRepoPath(alias: string, path: string): string {
  return alias + ":" + path;
}

/** Which repo a stored or requested path belongs to, and its path inside that repo. */
export function splitRepoPath(name: string, repos: RepoTarget[]): { target: RepoTarget; path: string } | null {
  if (repos.length === 0) return null;
  const colon = name.indexOf(":");
  if (colon > 0) {
    const alias = name.slice(0, colon).trim().toLowerCase();
    const target = repos.find((item) => item.alias === alias);
    if (target) return { target, path: name.slice(colon + 1).replace(/^\/+/, "") };
  }
  return { target: repos[0]!, path: name };
}

export function canonicalRepoPath(name: string, repos: RepoTarget[]): string {
  const split = splitRepoPath(name, repos);
  if (!split) return name;
  return split.target.primary ? split.path : prefixRepoPath(split.target.alias, split.path);
}

export function multiRepoTools(repos: RepoTarget[]): MultiRepoTools | undefined {
  if (repos.length < 2) return undefined;
  return {
    aliases: repos.map((item) => item.alias),
    canonicalPath: (path) => canonicalRepoPath(path, repos),
    labels: Object.fromEntries(repos.map((item) => [item.alias, item.link.owner + "/" + item.link.repo])),
  };
}

const PATH_KEYS = ["filename", "file", "name", "path"];

/** Applies a tool call's "repo" argument and the primary repo prefix to its paths. Single-repo calls pass through. */
export function withRepoPaths<T extends Record<string, unknown>>(args: T, multi: MultiRepoTools | undefined): T {
  if (!multi) return args;
  const out: Record<string, unknown> = { ...args };
  const repo = cleanRepoAlias(out.repo);
  const scoped = repo && multi.aliases.includes(repo) ? repo : null;
  const fix = (value: string) => {
    const hasPrefix = multi.aliases.some((alias) => value.toLowerCase().startsWith(alias + ":"));
    return multi.canonicalPath(scoped && !hasPrefix ? prefixRepoPath(scoped, value) : value);
  };
  for (const key of PATH_KEYS) if (typeof out[key] === "string") out[key] = fix(out[key] as string);
  for (const key of ["file_names", "fileNames", "files"]) {
    if (Array.isArray(out[key])) out[key] = (out[key] as unknown[]).map((item) => (typeof item === "string" ? fix(item) : item));
  }
  if (scoped && typeof out.path_prefix !== "string") out.path_prefix = fix(scoped + ":");
  else if (typeof out.path_prefix === "string" && (out.path_prefix as string).trim()) out.path_prefix = fix((out.path_prefix as string).trim());
  return out as T;
}

/** The primary link with every repo's remote files, extras prefixed, so list_files and reads see them all. */
export function combinedRepoLink(repos: RepoTarget[]): GithubRepoLink | undefined {
  const primary = repos[0];
  if (!primary) return undefined;
  if (repos.length < 2) return primary.link;
  const remoteFiles = [...(primary.link.remoteFiles ?? [])];
  for (const target of repos.slice(1)) {
    for (const file of target.link.remoteFiles ?? []) remoteFiles.push({ path: prefixRepoPath(target.alias, file.path), size: file.size });
  }
  return { ...primary.link, remoteFiles, treeTruncated: repos.some((item) => item.link.treeTruncated === true) || undefined };
}

type ReadRemote = (path: string) => Promise<{ content: string } | { error: string }>;

/** Sends each remote read to the repo its path belongs to. */
export function routeRemoteReads(repos: RepoTarget[], readerFor: (target: RepoTarget) => ReadRemote): ReadRemote {
  return async (name) => {
    const split = splitRepoPath(name, repos);
    const path = split ? isReadableRepoPath(split.path) : null;
    if (!split || !path) return { error: "missing" };
    return readerFor(split.target)(path);
  };
}

/** Searches the repo a path prefix names, or every repo when there is none. Extra repo paths come back prefixed. */
export function routeSearch(repos: RepoTarget[], searchFor: (target: RepoTarget) => SearchRepo | undefined): SearchRepo {
  return async (query, options) => {
    const prefix = options?.pathPrefix?.trim() ?? "";
    let picked: { target: RepoTarget; prefix: string }[];
    if (prefix) {
      const split = splitRepoPath(prefix, repos);
      picked = split ? [{ target: split.target, prefix: split.path }] : [];
    } else {
      picked = repos.map((target) => ({ target, prefix: "" }));
    }
    const results = await Promise.all(
      picked.map(async ({ target, prefix: inner }) => {
        const search = searchFor(target);
        if (!search) return { matches: [] as CodeMatch[], error: "search" };
        try {
          const found = await search(query, inner ? { pathPrefix: inner } : undefined);
          return { ...found, matches: found.matches.map((match) => ({ ...match, path: target.primary ? match.path : prefixRepoPath(target.alias, match.path) })) };
        } catch {
          return { matches: [] as CodeMatch[], error: "search" };
        }
      }),
    );
    const matches = results.flatMap((item) => item.matches);
    const failed = results.length > 0 && results.every((item) => item.error);
    return { matches, ...(results.some((item) => item.truncated) ? { truncated: true } : {}), ...(failed ? { error: "search" } : {}) };
  };
}

/** Files of one repo with paths inside that repo. Primary files are the ones without an extra repo prefix. */
export function filesOfRepo<T extends { name: string }>(files: T[], target: RepoTarget, repos: RepoTarget[]): (T & { repoPath: string })[] {
  const out: (T & { repoPath: string })[] = [];
  for (const file of files) {
    const split = splitRepoPath(file.name, repos);
    if (!split || split.target.alias !== target.alias) continue;
    if (target.primary && file.name !== split.path) continue;
    out.push({ ...file, repoPath: split.path });
  }
  return out;
}

/** Imported files of an extra repo, stored with its prefix. */
export function prefixImportedFiles(alias: string, files: { path: string; content: string }[]): { path: string; content: string }[] {
  return files.map((file) => ({ ...file, path: prefixRepoPath(alias, file.path) }));
}

/** Drops an extra repo's files from the project. */
export function withoutRepoFiles(files: ProjectFile[], alias: string): ProjectFile[] {
  return files.filter((file) => !file.name.toLowerCase().startsWith(alias + ":"));
}

/** Tells the Director which repos exist and how to address them. Empty for single-repo projects. */
export function reposPromptBlock(locale: Locale, repos: RepoTarget[]): string {
  if (repos.length < 2) return "";
  const [primary, ...extras] = repos;
  if (locale === "en") {
    return [
      "Repositories in this project (several). Every file belongs to one:",
      "- " + primary!.alias + ": " + primary!.link.owner + "/" + primary!.link.repo + " (main). Its paths have no prefix; «" + primary!.alias + ":path» also works.",
      ...extras.map((item) => "- " + item.alias + ": " + item.link.owner + "/" + item.link.repo + ". Its paths start with «" + item.alias + ":», for example " + item.alias + ":src/index.ts."),
      "Use those prefixes in read_file, write_file, edit_file and search_code (path_prefix «" + extras[0]!.alias + ":» or repo «" + extras[0]!.alias + "»). search_code without a prefix searches every repository.",
      "The prefix has a colon. «" + extras[0]!.alias + "/…» with a slash is a normal folder of the main repository. Copy paths exactly as search_code returns them; do not build them from URLs.",
      "Rule: if the request touches more than one repository, your FIRST action is investigate_repo for each; do not search or read yourself before that.",
      "When a question or task spans repositories, first call investigate_repo once per repository involved, with a concrete question for that side (for example: which endpoint it calls and which fields it reads). Then combine the findings and answer with finish, citing «repo:path:line». Do not reread files the findings already cover.",
      "For changes, split them by repository: one worker brief per repository, and check that both sides match (API routes, field names, types) before you finish.",
      "Each repository you change gets its own draft pull request, and the pull requests link to each other.",
    ].join("\n");
  }
  return [
    "Repositorios de este proyecto (varios). Cada archivo pertenece a uno:",
    "- " + primary!.alias + ": " + primary!.link.owner + "/" + primary!.link.repo + " (principal). Sus rutas van sin prefijo; también vale «" + primary!.alias + ":ruta».",
    ...extras.map((item) => "- " + item.alias + ": " + item.link.owner + "/" + item.link.repo + ". Sus rutas empiezan por «" + item.alias + ":», por ejemplo " + item.alias + ":src/index.ts."),
    "Usa esos prefijos en read_file, write_file, edit_file y search_code (path_prefix «" + extras[0]!.alias + ":» o repo «" + extras[0]!.alias + "»). search_code sin prefijo busca en todos los repositorios.",
    "El prefijo lleva dos puntos. «" + extras[0]!.alias + "/…» con barra es una carpeta normal del repositorio principal. Copia las rutas tal como las devuelve search_code; no las construyas a partir de URLs.",
    "Regla: si la petición toca más de un repositorio, tu PRIMERA acción es investigate_repo para cada uno; no busques ni leas tú antes.",
    "Si una pregunta o tarea abarca varios repositorios, primero llama a investigate_repo una vez por cada repositorio implicado, con una pregunta concreta para ese lado (por ejemplo: qué endpoint llama y qué campos lee). Después combina los hallazgos y responde con finish, citando «repo:ruta:línea». No vuelvas a leer archivos que los hallazgos ya cubren.",
    "Para cambios, repártelos por repositorio: un encargo a un trabajador por repositorio, y comprueba que los dos lados encajan (rutas de la API, nombres de campos, tipos) antes de terminar.",
    "Cada repositorio que cambies recibe su propio PR en borrador, y los PR se enlazan entre sí.",
  ].join("\n");
}

/** Lines added to each pull request so the ones from the same task point at each other. */
export function crossLinkSection(locale: Locale, pulls: { alias: string; repo: string; url: string }[], selfAlias: string): string {
  const others = pulls.filter((item) => item.alias !== selfAlias);
  if (others.length === 0) return "";
  const head = locale === "en" ? "Related pull requests from the same Batuta task (merge them together):" : "PR relacionados de la misma tarea de Batuta (fusiónalos a la vez):";
  return [head, ...others.map((item) => "- " + item.alias + " (" + item.repo + "): " + item.url)].join("\n");
}
