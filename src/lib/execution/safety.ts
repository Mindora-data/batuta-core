import { UnsafePathError } from "@/lib/execution/errors";
import type { ExecutionFile } from "@/lib/execution/types";

export const MAX_STREAM_CHARS = 32 * 1024;
export const DEFAULT_TIMEOUT_MS = 120_000;
export const MAX_TIMEOUT_MS = 300_000;
export const MIN_TIMEOUT_MS = 1_000;
export const MAX_TEXT_FILE_CHARS = 512 * 1024;
export const MAX_EXECUTION_FILES = 400;

const TRUNCATION_MARK = "\n…[truncated]…\n";

function decodeSegment(segment: string): string {
  let current = segment;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!current.includes("%")) break;
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

export function normalizeRelativePath(input: string): string {
  if (typeof input !== "string" || input.includes("\0")) throw new UnsafePathError(String(input));
  const raw = input.replace(/\\/g, "/").trim();
  if (!raw || raw.startsWith("/") || raw.startsWith("~") || /^[a-zA-Z]:/.test(raw)) throw new UnsafePathError(input);
  const parts = raw.split("/").filter((part) => part.length > 0 && part !== ".");
  if (parts.length === 0) throw new UnsafePathError(input);
  const decoded = parts.map(decodeSegment);
  if (decoded.some((part) => !part || part === ".." || part.includes("/") || part.includes("\\") || part.includes("\0") || part === ".")) {
    throw new UnsafePathError(input);
  }
  const joined = decoded.join("/");
  if (!joined || joined.length > 240 || joined.split("/").some((part) => part === "..")) throw new UnsafePathError(input);
  return joined;
}

export function truncateStream(text: string, max = MAX_STREAM_CHARS): { text: string; truncated: boolean } {
  const value = typeof text === "string" ? text : "";
  if (value.length <= max) return { text: value, truncated: false };
  const budget = Math.max(0, max - TRUNCATION_MARK.length);
  const head = Math.ceil(budget * 0.65);
  const tail = budget - head;
  return {
    text: `${value.slice(0, head)}${TRUNCATION_MARK}${tail > 0 ? value.slice(value.length - tail) : ""}`,
    truncated: true,
  };
}

export function prepareStreams(stdout: string, stderr: string): { stdout: string; stderr: string; truncated: boolean } {
  const out = truncateStream(stdout);
  const err = truncateStream(stderr);
  return { stdout: out.text, stderr: err.text, truncated: out.truncated || err.truncated };
}

export function clampTimeout(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(parsed)));
}

export function clampIterations(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(parsed)) return 5;
  return Math.min(10, Math.max(1, Math.floor(parsed)));
}

export function sanitizeCommand(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const command = value.replace(/\0/g, "").trim();
  if (!command || command.length > 400 || /[\r\n]/.test(command)) return null;
  return command;
}

export function sanitizeWorkspace(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300 || trimmed.includes("\0") || /[\r\n]/.test(trimmed)) return undefined;
  if (trimmed.split(/[\\/]/).includes("..")) return undefined;
  if (trimmed === "~" || trimmed.startsWith("~/")) return trimmed.replace(/\\/g, "/");
  if (trimmed.startsWith("/") || /^[A-Za-z]:[\\/]/.test(trimmed)) return trimmed.replace(/\\/g, "/");
  return undefined;
}

export function sanitizeEnv(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const env: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (key === "PATH" || key === "NODE_OPTIONS" || key === "LD_PRELOAD" || key === "LD_LIBRARY_PATH") continue;
    if (typeof entry !== "string" || entry.length > 4_000 || entry.includes("\0")) continue;
    env[key] = entry;
    if (Object.keys(env).length >= 30) break;
  }
  return Object.keys(env).length > 0 ? env : undefined;
}

export function sanitizeExecutionFiles(value: unknown): ExecutionFile[] {
  if (!Array.isArray(value)) return [];
  const files: ExecutionFile[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { path?: unknown; content?: unknown };
    if (typeof record.path !== "string" || typeof record.content !== "string") continue;
    if (record.content.length > MAX_TEXT_FILE_CHARS || record.content.includes("\0")) continue;
    try {
      files.push({ path: normalizeRelativePath(record.path), content: record.content });
    } catch {
      continue;
    }
    if (files.length >= MAX_EXECUTION_FILES) break;
  }
  return files;
}

export function mergeExecutionFiles(base: ExecutionFile[], updates: ExecutionFile[] | undefined): ExecutionFile[] {
  if (!updates || updates.length === 0) return base.map((file) => ({ ...file }));
  const map = new Map(base.map((file) => [file.path, { ...file }]));
  for (const file of updates) map.set(file.path, { path: file.path, content: file.content });
  return [...map.values()];
}

export function isBinaryText(content: string): boolean {
  return content.includes("\0");
}

const SENSITIVE_SEGMENTS = new Set([".ssh", ".gnupg", ".aws", ".kube", ".docker", ".netrc", ".npmrc", ".git", "Keychains", "Cookies"]);

/** Credential stores, git metadata, and the runner token stay out of model writes. */
export function isSensitiveRelativePath(input: string): boolean {
  const parts = input.replace(/\\/g, "/").split("/");
  return parts.some((part) => SENSITIVE_SEGMENTS.has(part) || part === ".batuta-runner.json");
}
