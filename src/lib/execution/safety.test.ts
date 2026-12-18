import { describe, expect, it } from "vitest";
import { UnsafePathError } from "@/lib/execution/errors";
import {
  clampTimeout,
  DEFAULT_TIMEOUT_MS,
  MAX_STREAM_CHARS,
  MAX_TIMEOUT_MS,
  normalizeRelativePath,
  sanitizeExecutionFiles,
  sanitizeWorkspace,
  truncateStream,
} from "@/lib/execution/safety";
import { defaultExecutionSettings } from "@/lib/execution/settings";

describe("execution paths", () => {
  it("keeps a normal relative path and drops the dot segments", () => {
    expect(normalizeRelativePath("src/app.ts")).toBe("src/app.ts");
    expect(normalizeRelativePath("./src/./app.ts")).toBe("src/app.ts");
    expect(normalizeRelativePath("src\\app.ts")).toBe("src/app.ts");
  });

  it("blocks traversal, absolute paths, and encoded escapes", () => {
    const blocked = ["../etc/passwd", "/etc/passwd", "foo/../../etc/passwd", "foo/bar/..", "C:\\Windows\\system32", "foo/%2e%2e/bar", "foo/%252e%252e/secret", "", "~/.ssh/id_rsa", "foo/\0/bar"];
    for (const sample of blocked) {
      expect(() => normalizeRelativePath(sample), sample).toThrow(UnsafePathError);
    }
  });

  it("drops unsafe files and keeps a safe text file", () => {
    const files = sanitizeExecutionFiles([
      { path: "src/ok.ts", content: "export const a = 1;\n" },
      { path: "../evil.ts", content: "nope" },
      { path: "/etc/passwd", content: "nope" },
      { path: "bin.dat", content: "a\0b" },
    ]);
    expect(files).toEqual([{ path: "src/ok.ts", content: "export const a = 1;\n" }]);
  });

  it("keeps a home or absolute workspace and drops traversal", () => {
    expect(sanitizeWorkspace("~/Projects/acme-mobile")).toBe("~/Projects/acme-mobile");
    expect(sanitizeWorkspace("/Users/me/Projects/acme-mobile")).toBe("/Users/me/Projects/acme-mobile");
    expect(sanitizeWorkspace("~/Projects/../.ssh")).toBeUndefined();
    expect(sanitizeWorkspace("src/app.ts")).toBeUndefined();
    expect(sanitizeWorkspace("")).toBeUndefined();
  });
});

describe("log truncation and timeouts", () => {
  it("keeps the start and the end of a long stream", () => {
    const head = "HEAD-START";
    const tail = "TAIL-ERROR";
    const text = `${head}${"x".repeat(MAX_STREAM_CHARS)}${tail}`;
    const truncated = truncateStream(text);
    expect(truncated.truncated).toBe(true);
    expect(truncated.text.length).toBeLessThanOrEqual(MAX_STREAM_CHARS);
    expect(truncated.text.startsWith(head)).toBe(true);
    expect(truncated.text.endsWith(tail)).toBe(true);
    expect(truncated.text).toContain("[truncated]");
    expect(truncateStream("short").truncated).toBe(false);
  });

  it("defaults to 120s and never exceeds 300s", () => {
    expect(clampTimeout(undefined)).toBe(DEFAULT_TIMEOUT_MS);
    expect(clampTimeout(0)).toBe(DEFAULT_TIMEOUT_MS);
    expect(clampTimeout(-5)).toBe(DEFAULT_TIMEOUT_MS);
    expect(clampTimeout(10_000)).toBe(10_000);
    expect(clampTimeout(9_000_000)).toBe(MAX_TIMEOUT_MS);
    expect(DEFAULT_TIMEOUT_MS).toBe(120_000);
    expect(MAX_TIMEOUT_MS).toBe(300_000);
  });
});

describe("default execution", () => {
  it("stays on chat only", () => {
    expect(defaultExecutionSettings().target).toBe("chat-only");
    expect(defaultExecutionSettings().autonomous).toBe(false);
    expect(defaultExecutionSettings().maxIterations).toBe(5);
  });
});
