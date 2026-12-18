/**
 * Order in which a large repository is brought into a project.
 * Rules and manifests first, then source code, then tests, then docs and the rest.
 * Inside the same rank, shallower paths come first and then alphabetical order, so the result is stable.
 */

const RULE_FILES = new Set(["agents.md", "claude.md", ".cursorrules", "copilot-instructions.md", "gemini.md"]);
const MANIFESTS = new Set([
  "package.json",
  "tsconfig.json",
  "app.json",
  "eas.json",
  "next.config.ts",
  "next.config.js",
  "next.config.mjs",
  "vite.config.ts",
  "vitest.config.ts",
  "jest.config.js",
  "jest.config.ts",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "cargo.toml",
  "vercel.json",
]);
const SOURCE_EXTENSIONS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "rb", "java", "kt", "swift", "sql", "prisma", "vue", "svelte", "css"]);
const SOURCE_ROOTS = new Set(["src", "app", "lib", "components", "services", "hooks", "server", "api", "pages", "modules", "types", "utils"]);
const LOW_ROOTS = new Set(["experimentos", "experiments", "examples", "fixtures", "__fixtures__", "mocks", "__mocks__", "e2e", "scripts", "public", "assets", "imagenes", "images", "maintenance-page", "deploy", "systemd"]);

function lower(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
}

function isTestPath(path: string): boolean {
  return /(^|\/)(__tests__|tests?)\//.test(path) || /\.(test|spec)\.[a-z]+$/.test(path);
}

/** 0 is read first. */
export function importRank(path: string): number {
  const p = lower(path);
  const parts = p.split("/");
  const name = parts[parts.length - 1] ?? p;
  const depth = parts.length - 1;
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (RULE_FILES.has(name) && (depth === 0 || p.startsWith(".github/") || p.startsWith(".cursor/"))) return 0;
  if (p.startsWith(".cursor/rules/")) return 0;
  if (depth === 0 && (name === "readme.md" || MANIFESTS.has(name))) return 1;
  if (/(^|\/)docs\/[^/]*(estado|state|status|roadmap|hoja-de-ruta|architecture|arquitectura)[^/]*\.md$/.test(p)) return 2;
  if (MANIFESTS.has(name)) return 3;
  const top = parts[0] ?? "";
  if (LOW_ROOTS.has(top)) return 8;
  if (isTestPath(p)) return 6;
  if (SOURCE_EXTENSIONS.has(ext)) return SOURCE_ROOTS.has(top) || depth === 0 ? 4 : 5;
  if (ext === "md" || ext === "mdx") return 7;
  return 7;
}

export function compareImportOrder(a: string, b: string): number {
  const rank = importRank(a) - importRank(b);
  if (rank !== 0) return rank;
  const depth = a.split("/").length - b.split("/").length;
  if (depth !== 0) return depth;
  return a.localeCompare(b);
}

export function sortForImport<T extends { path: string }>(files: T[]): T[] {
  return [...files].sort((left, right) => compareImportOrder(left.path, right.path));
}
