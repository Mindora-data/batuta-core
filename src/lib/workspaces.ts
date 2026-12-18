import { normalizeRelativePath } from "@/lib/execution/safety";
import { uid } from "@/lib/id";
import type { Locale } from "@/lib/i18n";
import { projectSlug } from "@/lib/zip";
import type { GithubRemoteFile, GithubRepoLink, GithubSnapshotEntry, LocalFolderLink, ProjectFile } from "@/lib/types";
import { sortForImport } from "@/lib/repo-priority";
import { filesOfRepo, projectRepos, reposPromptBlock, cleanRepoAlias, MAX_EXTRA_REPOS } from "@/lib/multi-repo";
import { projectRulesBlock } from "@/lib/project-rules";

export const NOISE_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".cache",
  "out",
  "__pycache__",
  ".venv",
  "venv",
]);

export const LOCKFILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "npm-shrinkwrap.json",
  "cargo.lock",
  "poetry.lock",
  "pipfile.lock",
  "composer.lock",
  "gemfile.lock",
  "packages.lock.json",
  "go.sum",
]);

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "icns",
  "pdf",
  "zip",
  "gz",
  "tgz",
  "bz2",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "eot",
  "otf",
  "mp3",
  "mp4",
  "mov",
  "webm",
  "wav",
  "ogg",
  "wasm",
  "exe",
  "dmg",
  "bin",
  "pyc",
  "class",
  "so",
  "dylib",
  "a",
  "o",
  "jar",
  "deb",
  "rpm",
  "psd",
  "ai",
  "sketch",
]);

export const GITHUB_MAX_FILES = 160;
export const GITHUB_MAX_FILE_BYTES = 200_000;
export const GITHUB_MAX_TOTAL_BYTES = 1_600_000;
export const REMOTE_INDEX_LIMIT = 8_000;

export const LOCAL_MAX_FILES = 400;
export const LOCAL_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const LOCAL_MAX_TOTAL_BYTES = 8 * 1024 * 1024;

const OVERVIEW_FILES = 60;
const OVERVIEW_CHARS = 1_500;

export type SkipReason = "noise" | "lockfile" | "binary" | "oversize" | "cap" | "unsafe";

export type TreeFile = {
  path: string;
  size: number;
};

export type FilteredTree = {
  kept: TreeFile[];
  skipped: { path: string; reason: SkipReason }[];
};

const OWNER_REPO = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9._-]{1,100})$/;

export function parseOwnerRepo(input: string): { owner: string; repo: string } | null {
  const match = OWNER_REPO.exec(input.trim());
  if (!match) return null;
  const repo = match[2];
  if (repo === "." || repo === ".." || repo.startsWith(".")) return null;
  return { owner: match[1], repo };
}

export function parseBranch(input: string): string | null {
  const branch = input.trim();
  if (!branch || branch.length > 120) return null;
  if (branch.startsWith("/") || branch.endsWith("/") || branch.endsWith(".lock")) return null;
  if (branch.includes("..") || branch.includes("//") || branch.includes("@{") || branch.includes("~")) return null;
  if (!/^[A-Za-z0-9._/-]+$/.test(branch)) return null;
  return branch;
}

export function parseGithubRepoLink(value: unknown): GithubRepoLink | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const owner = typeof record.owner === "string" ? record.owner : "";
  const repo = typeof record.repo === "string" ? record.repo : "";
  const parsed = parseOwnerRepo(`${owner}/${repo}`);
  if (!parsed) return undefined;
  const branch = parseBranch(typeof record.branch === "string" ? record.branch : "") ?? "main";
  const lastSyncedAt =
    typeof record.lastSyncedAt === "number" && Number.isFinite(record.lastSyncedAt) && record.lastSyncedAt > 0
      ? Math.round(record.lastSyncedAt)
      : undefined;
  const remote = parseRemoteFiles(record.remoteFiles);
  const treeTruncated = record.treeTruncated === true || remote.truncated;
  const snapshot = parseSnapshot(record.snapshot);
  const alias = cleanRepoAlias(record.alias);
  return {
    owner: parsed.owner,
    repo: parsed.repo,
    branch,
    ...(lastSyncedAt ? { lastSyncedAt } : {}),
    ...(remote.files.length ? { remoteFiles: remote.files } : {}),
    ...(treeTruncated ? { treeTruncated: true } : {}),
    ...(snapshot ? { snapshot } : {}),
    ...(alias ? { alias } : {}),
  };
}

/** Extra repos saved on a project, each with a valid short name. */
export function parseExtraRepos(value: unknown): GithubRepoLink[] {
  if (!Array.isArray(value)) return [];
  const repos: GithubRepoLink[] = [];
  for (const item of value) {
    const link = parseGithubRepoLink(item);
    if (!link?.alias || repos.some((saved) => saved.alias === link.alias)) continue;
    repos.push(link);
    if (repos.length >= MAX_EXTRA_REPOS) break;
  }
  return repos;
}

function parseSnapshot(value: unknown): GithubSnapshotEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const files: GithubSnapshotEntry[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { path?: unknown; hash?: unknown };
    if (typeof record.path !== "string" || typeof record.hash !== "string") continue;
    const path = safeProjectPath(record.path);
    if (!path || seen.has(path) || !/^[0-9a-f]{1,16}$/.test(record.hash)) continue;
    seen.add(path);
    files.push({ path, hash: record.hash });
    if (files.length >= 400) break;
  }
  return files.length ? files : undefined;
}

/** Small stable hash so the review card can tell new files from edited ones without storing a second copy. */
export function contentHash(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash, 33) ^ value.charCodeAt(index);
  return (hash >>> 0).toString(16);
}

export function snapshotEntries(files: { path: string; content: string }[]): GithubSnapshotEntry[] {
  const out: GithubSnapshotEntry[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const path = safeProjectPath(file.path);
    if (!path || seen.has(path) || typeof file.content !== "string" || file.content.includes("\0")) continue;
    seen.add(path);
    out.push({ path, hash: contentHash(file.content) });
    if (out.length >= 400) break;
  }
  return out;
}

export function diffAgainstSnapshot(
  snapshot: GithubSnapshotEntry[],
  files: { name: string; content: string }[],
): { added: number; modified: number; deleted: number; deletedPaths: string[] } {
  const current = new Map<string, string>();
  for (const file of files) {
    const name = safeProjectPath(file.name);
    if (!name || current.has(name)) continue;
    current.set(name, contentHash(file.content));
  }
  const known = new Set<string>();
  let modified = 0;
  const deletedPaths: string[] = [];
  for (const entry of snapshot) {
    if (known.has(entry.path)) continue;
    known.add(entry.path);
    const hash = current.get(entry.path);
    if (hash === undefined) deletedPaths.push(entry.path);
    else if (hash !== entry.hash) modified += 1;
  }
  let added = 0;
  for (const name of current.keys()) {
    if (!known.has(name)) added += 1;
  }
  return { added, modified, deleted: deletedPaths.length, deletedPaths };
}

export function reviewAgainstSnapshot(project: {
  githubRepo?: GithubRepoLink;
  extraRepos?: GithubRepoLink[];
  files: { name: string; content: string }[];
}): { added: number; modified: number; deleted: number; deletedPaths: string[] } {
  const snapshot = project.githubRepo?.snapshot ?? [];
  if (!project.githubRepo) return { added: 0, modified: 0, deleted: 0, deletedPaths: [] };
  const repos = projectRepos(project);
  // Several repos: the primary repo only counts its own (unprefixed) files.
  const files = repos.length > 1 ? filesOfRepo(project.files, repos[0]!, repos) : project.files;
  if (snapshot.length === 0) return { added: files.length, modified: 0, deleted: 0, deletedPaths: [] };
  return diffAgainstSnapshot(snapshot, files);
}

export type RepoReview = { alias: string; link: GithubRepoLink; primary: boolean; added: number; modified: number; deleted: number; deletedPaths: string[] };

/** The review per linked repo, primary first, with paths inside each repo. */
export function reviewByRepo(project: { githubRepo?: GithubRepoLink; extraRepos?: GithubRepoLink[]; files: { name: string; content: string }[] }): RepoReview[] {
  const repos = projectRepos(project);
  return repos.map((target) => {
    const files = filesOfRepo(project.files, target, repos).map((file) => ({ name: file.repoPath, content: file.content }));
    const snapshot = target.link.snapshot ?? [];
    const diff = snapshot.length === 0 ? { added: files.length, modified: 0, deleted: 0, deletedPaths: [] as string[] } : diffAgainstSnapshot(snapshot, files);
    return { alias: target.alias, link: target.link, primary: target.primary, ...diff };
  });
}

/** Keep the first import as the baseline. A different repository starts a new one. */
export function withImportSnapshot(
  current: GithubRepoLink | undefined,
  link: GithubRepoLink,
  incoming: { path: string; content: string }[],
): GithubRepoLink {
  const same =
    current &&
    current.owner.toLowerCase() === link.owner.toLowerCase() &&
    current.repo.toLowerCase() === link.repo.toLowerCase() &&
    current.snapshot?.length;
  const snapshot = same ? current.snapshot : snapshotEntries(incoming);
  return snapshot?.length ? { ...link, snapshot } : link;
}

function parseRemoteFiles(value: unknown): { files: GithubRemoteFile[]; truncated: boolean } {
  if (!Array.isArray(value)) return { files: [], truncated: false };
  const files: GithubRemoteFile[] = [];
  const seen = new Set<string>();
  let overflow = false;
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { path?: unknown; size?: unknown };
    if (typeof record.path !== "string") continue;
    const path = safeProjectPath(record.path);
    if (!path || seen.has(path)) continue;
    const size = typeof record.size === "number" && Number.isFinite(record.size) && record.size >= 0 ? Math.min(Math.round(record.size), GITHUB_MAX_FILE_BYTES) : 0;
    if (skipReason(path, size, GITHUB_MAX_FILE_BYTES)) continue;
    if (files.length >= REMOTE_INDEX_LIMIT) {
      overflow = true;
      break;
    }
    seen.add(path);
    files.push({ path, size });
  }
  return { files, truncated: overflow };
}

export function bookmarkRepo(link: GithubRepoLink): GithubRepoLink {
  return {
    owner: link.owner,
    repo: link.repo,
    branch: link.branch,
    ...(link.lastSyncedAt ? { lastSyncedAt: link.lastSyncedAt } : {}),
  };
}

export function normalizeFolderPath(input: string): string | null {
  if (typeof input !== "string" || input.includes("\0") || /[\r\n]/.test(input)) return null;
  const trimmed = input.trim().replace(/\\/g, "/");
  if (!trimmed || trimmed.length > 300) return null;
  const parts = trimmed.split("/").filter((part, index) => part.length > 0 || index === 0);
  if (parts.some((part) => part === "..")) return null;
  const home = trimmed === "~" || trimmed.startsWith("~/");
  const unix = trimmed.startsWith("/");
  const windows = /^[A-Za-z]:\//.test(trimmed);
  if (!home && !unix && !windows) return null;
  return trimmed.replace(/\/{2,}/g, "/");
}

export function parseLocalFolderLink(value: unknown): LocalFolderLink | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim().slice(0, 80) : "";
  const path = typeof record.path === "string" ? normalizeFolderPath(record.path) : null;
  const id = typeof record.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(record.id) ? record.id : "";
  if (!name || !path || !id) return undefined;
  return { id, name, path };
}

export function parseSavedRepos(value: unknown): GithubRepoLink[] {
  if (!Array.isArray(value)) return [];
  const repos: GithubRepoLink[] = [];
  for (const item of value) {
    const link = parseGithubRepoLink(item);
    if (!link) continue;
    if (repos.some((saved) => saved.owner.toLowerCase() === link.owner.toLowerCase() && saved.repo.toLowerCase() === link.repo.toLowerCase())) continue;
    repos.push(bookmarkRepo(link));
    if (repos.length >= 40) break;
  }
  return repos;
}

export function parseLocalFolders(value: unknown): LocalFolderLink[] {
  if (!Array.isArray(value)) return [];
  const folders: LocalFolderLink[] = [];
  for (const item of value) {
    const folder = parseLocalFolderLink(item);
    if (!folder || folders.some((saved) => saved.id === folder.id)) continue;
    folders.push(folder);
    if (folders.length >= 40) break;
  }
  return folders;
}

export function workspaceColumnValue(teamConfig: Record<string, unknown>): Record<string, unknown> {
  const githubRepo = parseGithubRepoLink(teamConfig.githubRepo);
  const localFolder = parseLocalFolderLink(teamConfig.localFolder);
  const extraRepos = githubRepo ? parseExtraRepos(teamConfig.extraRepos) : [];
  return {
    ...(githubRepo ? { githubRepo } : {}),
    ...(extraRepos.length ? { extraRepos } : {}),
    ...(localFolder ? { localFolder } : {}),
  };
}

export function readProjectLinks(teamConfig: unknown, column: unknown): { githubRepo?: GithubRepoLink; extraRepos?: GithubRepoLink[]; localFolder?: LocalFolderLink } {
  const team = teamConfig && typeof teamConfig === "object" && !Array.isArray(teamConfig) ? (teamConfig as Record<string, unknown>) : {};
  const stored = column && typeof column === "object" && !Array.isArray(column) ? (column as Record<string, unknown>) : {};
  const githubRepo = parseGithubRepoLink(stored.githubRepo) ?? parseGithubRepoLink(team.githubRepo);
  const localFolder = parseLocalFolderLink(stored.localFolder) ?? parseLocalFolderLink(team.localFolder);
  const storedExtras = parseExtraRepos(stored.extraRepos);
  const extraRepos = githubRepo ? (storedExtras.length ? storedExtras : parseExtraRepos(team.extraRepos)) : [];
  return {
    ...(githubRepo ? { githubRepo } : {}),
    ...(extraRepos.length ? { extraRepos } : {}),
    ...(localFolder ? { localFolder } : {}),
  };
}

export function workspaceSourceLabel(project: { githubRepo?: GithubRepoLink; extraRepos?: GithubRepoLink[]; localFolder?: LocalFolderLink }): string {
  const repos = projectRepos(project);
  if (repos.length > 1) return repos.map((item) => item.alias + ": " + item.link.owner + "/" + item.link.repo).join(" + ");
  if (project.githubRepo) return `${project.githubRepo.owner}/${project.githubRepo.repo} · ${project.githubRepo.branch}`;
  if (project.localFolder) return project.localFolder.path;
  return "";
}

export function safeProjectPath(input: string): string | null {
  try {
    const normalized = normalizeRelativePath(input);
    return normalized.length > 240 ? null : normalized;
  } catch {
    return null;
  }
}

export function batutaBranchName(projectName: string, now: number): string {
  const slug = projectSlug(projectName).slice(0, 40);
  const stamp = Math.max(0, Math.floor(now / 1000));
  return `batuta/${slug}-${stamp}`;
}

function basename(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

function extensionOf(path: string): string {
  const name = basename(path).toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1);
}

export function skipReason(path: string, size: number, maxFileBytes: number): SkipReason | null {
  const safe = safeProjectPath(path);
  if (!safe) return "unsafe";
  const parts = safe.split("/");
  if (parts.some((part) => NOISE_DIRECTORIES.has(part) || part === ".DS_Store")) return "noise";
  const name = basename(safe).toLowerCase();
  if (LOCKFILES.has(name)) return "lockfile";
  if (BINARY_EXTENSIONS.has(extensionOf(safe))) return "binary";
  if (!Number.isFinite(size) || size < 0 || size > maxFileBytes) return "oversize";
  return null;
}

export function filterTree(files: TreeFile[], limits: { maxFiles: number; maxFileBytes: number; maxTotalBytes: number }): FilteredTree {
  const kept: TreeFile[] = [];
  const skipped: { path: string; reason: SkipReason }[] = [];
  let total = 0;
  // Rules, manifests and source code first: a large repo keeps what matters inside the cap.
  const ordered = sortForImport(files);
  for (const file of ordered) {
    const reason = skipReason(file.path, file.size, limits.maxFileBytes);
    if (reason) {
      skipped.push({ path: file.path, reason });
      continue;
    }
    if (kept.length >= limits.maxFiles || total + file.size > limits.maxTotalBytes) {
      skipped.push({ path: file.path, reason: "cap" });
      continue;
    }
    const path = safeProjectPath(file.path);
    if (!path) {
      skipped.push({ path: file.path, reason: "unsafe" });
      continue;
    }
    kept.push({ path, size: file.size });
    total += file.size;
  }
  return { kept, skipped };
}

export function filterGithubTree(files: TreeFile[]): FilteredTree {
  return filterTree(files, {
    maxFiles: GITHUB_MAX_FILES,
    maxFileBytes: GITHUB_MAX_FILE_BYTES,
    maxTotalBytes: GITHUB_MAX_TOTAL_BYTES,
  });
}

/** Safe text files past the snapshot cap. Noise, binaries, and oversized files stay out. */
export function remoteIndexFromSkipped(files: TreeFile[], skipped: { path: string; reason: SkipReason }[]): { remoteFiles: GithubRemoteFile[]; truncated: boolean } {
  const sizeOf = new Map<string, number>();
  for (const file of files) {
    const path = safeProjectPath(file.path);
    if (!path || sizeOf.has(path)) continue;
    const size = Number.isFinite(file.size) && file.size >= 0 ? Math.round(file.size) : 0;
    sizeOf.set(path, size);
  }
  const remoteFiles: GithubRemoteFile[] = [];
  const seen = new Set<string>();
  let overflow = false;
  for (const item of skipped) {
    if (item.reason !== "cap") continue;
    const path = safeProjectPath(item.path);
    if (!path || seen.has(path)) continue;
    const size = sizeOf.get(path) ?? 0;
    if (skipReason(path, size, GITHUB_MAX_FILE_BYTES)) continue;
    if (remoteFiles.length >= REMOTE_INDEX_LIMIT) {
      overflow = true;
      continue;
    }
    seen.add(path);
    remoteFiles.push({ path, size });
  }
  return { remoteFiles, truncated: overflow };
}

export function isReadableRepoPath(input: string): string | null {
  const path = safeProjectPath(input);
  if (!path) return null;
  if (skipReason(path, 0, GITHUB_MAX_FILE_BYTES)) return null;
  return path;
}

export function filterLocalFolder(files: TreeFile[]): FilteredTree {
  return filterTree(files, {
    maxFiles: LOCAL_MAX_FILES,
    maxFileBytes: LOCAL_MAX_FILE_BYTES,
    maxTotalBytes: LOCAL_MAX_TOTAL_BYTES,
  });
}

/** webkitdirectory paths start with the chosen folder name. Drop that single shared prefix. */
export function pathsFromDirectorySelection(entries: TreeFile[]): TreeFile[] {
  const normalized = entries
    .map((entry) => ({ path: entry.path.replace(/\\/g, "/").replace(/^\/+/, ""), size: entry.size }))
    .filter((entry) => entry.path.length > 0);
  if (normalized.length === 0 || normalized.some((entry) => !entry.path.includes("/"))) return normalized;
  const roots = new Set(normalized.map((entry) => entry.path.split("/")[0]));
  if (roots.size !== 1) return normalized;
  return normalized
    .map((entry) => ({ path: entry.path.split("/").slice(1).join("/"), size: entry.size }))
    .filter((entry) => entry.path.length > 0);
}

export function mergeImportedFiles(
  existing: ProjectFile[],
  incoming: { path: string; content: string }[],
  summary: string,
  now = Date.now(),
): { files: ProjectFile[]; imported: number; updated: number } {
  const files = existing.map((file) => ({ ...file, versions: file.versions.map((version) => ({ ...version })) }));
  let imported = 0;
  let updated = 0;
  for (const item of incoming) {
    const name = safeProjectPath(item.path);
    if (!name || typeof item.content !== "string" || item.content.includes("\0")) continue;
    const found = files.find((file) => file.name === name);
    if (!found) {
      files.push({ id: uid("file"), name, content: item.content, updatedAt: now, versions: [] });
      imported += 1;
      continue;
    }
    if (found.content === item.content) continue;
    found.versions = [
      { id: uid("ver"), content: found.content, summary: summary.slice(0, 200), createdAt: now },
      ...found.versions,
    ].slice(0, 12);
    found.content = item.content;
    found.updatedAt = now;
    found.encoding = undefined;
    updated += 1;
  }
  return { files, imported, updated };
}

export function upsertRepo(repos: GithubRepoLink[], link: GithubRepoLink): GithubRepoLink[] {
  const next = repos.filter(
    (item) => item.owner.toLowerCase() !== link.owner.toLowerCase() || item.repo.toLowerCase() !== link.repo.toLowerCase(),
  );
  return [link, ...next].slice(0, 40);
}

export function repositoryOverview(files: { name: string }[]): string {
  const paths = [...new Set(files.map((file) => safeProjectPath(file.name)).filter((name): name is string => Boolean(name)))].sort((a, b) =>
    a.localeCompare(b),
  );
  const shown = paths.slice(0, OVERVIEW_FILES);
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const filePath of shown) {
    const parts = filePath.split("/");
    const file = parts.pop() ?? filePath;
    for (let index = 0; index < parts.length; index += 1) {
      const key = parts.slice(0, index + 1).join("/");
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`${"  ".repeat(index)}${parts[index]}/`);
    }
    lines.push(`${"  ".repeat(parts.length)}${file}`);
  }
  let text = lines.join("\n");
  if (text.length > OVERVIEW_CHARS) text = `${text.slice(0, OVERVIEW_CHARS).trimEnd()}\n…`;
  if (paths.length > shown.length) {
    const extra = `\n… +${paths.length - shown.length}`;
    text = text.length + extra.length > OVERVIEW_CHARS + 16 ? `${text.slice(0, OVERVIEW_CHARS).trimEnd()}${extra}` : `${text}${extra}`;
  }
  return text;
}

export function workspaceBrief(
  locale: Locale,
  project: { githubRepo?: GithubRepoLink; extraRepos?: GithubRepoLink[]; localFolder?: LocalFolderLink; files: { name: string; content?: string }[] },
): string {
  const source = workspaceSourceLabel(project);
  if (!source) return "";
  const tree = repositoryOverview(project.files);
  const repos = projectRepos(project);
  const remoteCount = repos.length > 1 ? repos.reduce((sum, item) => sum + (item.link.remoteFiles?.length ?? 0), 0) : project.githubRepo?.remoteFiles?.length ?? 0;
  const remoteLine =
    remoteCount > 0
      ? locale === "en"
        ? `\n${remoteCount} more files stay on GitHub until they are needed.`
        : `\nHay ${remoteCount} archivos más en GitHub. Se leen cuando hacen falta.`
      : "";
  const cutLine = project.githubRepo?.treeTruncated
    ? locale === "en"
      ? "\nGitHub did not return the full list."
      : "\nGitHub no devolvió la lista completa."
    : "";
  const rules = repos.length > 1 ? multiRepoRules(locale, project.files, repos) : projectRulesBlock(locale, project.files);
  const reposBlock = reposPromptBlock(locale, repos);
  const rulesLine = (reposBlock ? "\n\n" + reposBlock : "") + (rules ? "\n\n" + rules : "");
  if (locale === "en") {
    return `Linked source: ${source}\nRepository structure:\n${tree || "(empty)"}${remoteLine}${cutLine}${rulesLine}`;
  }
  return `Fuente vinculada: ${source}\nEstructura del repositorio:\n${tree || "(vacío)"}${remoteLine}${cutLine}${rulesLine}`;
}

function multiRepoRules(locale: Locale, files: { name: string; content?: string }[], repos: ReturnType<typeof projectRepos>): string {
  const blocks: string[] = [];
  for (const target of repos) {
    const own = filesOfRepo(files, target, repos).map((file) => ({ name: file.repoPath, content: file.content }));
    const block = projectRulesBlock(locale, own);
    if (block) blocks.push("[" + target.alias + "] " + block);
  }
  return blocks.join("\n\n");
}

export function instructionsWithWorkspace(
  locale: Locale,
  instructions: string,
  project: { githubRepo?: GithubRepoLink; extraRepos?: GithubRepoLink[]; localFolder?: LocalFolderLink; files: { name: string; content?: string }[] },
): string {
  const brief = workspaceBrief(locale, project);
  const base = instructions.trim();
  if (!brief) return base;
  if (!base) return brief;
  return `${base}\n\n${brief}`;
}

export function projectUsesRelativePaths(project: { githubRepo?: GithubRepoLink; localFolder?: LocalFolderLink; files: { name: string }[] }): boolean {
  return Boolean(project.githubRepo || project.localFolder || project.files.some((file) => file.name.includes("/")));
}

export function isMissingWorkspaceColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { message?: unknown; code?: unknown; details?: unknown };
  const blob = `${typeof record.code === "string" ? record.code : ""} ${typeof record.message === "string" ? record.message : ""} ${typeof record.details === "string" ? record.details : ""}`.toLowerCase();
  if (!blob.includes("workspace")) return false;
  return blob.includes("42703") || blob.includes("pgrst204") || blob.includes("schema cache") || blob.includes("column") || blob.includes("could not find");
}
