import type { Locale } from "@/lib/i18n";
import { extractPdfText } from "@/lib/pdf-text";
import type { FileEncoding, FileWriteMeta, ProjectFile } from "@/lib/types";
import type { ZipEntry } from "@/lib/zip";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const TEXT_EXTENSIONS = new Set([
  "md",
  "markdown",
  "txt",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "py",
  "json",
  "html",
  "htm",
  "css",
  "csv",
  "yaml",
  "yml",
  "xml",
  "sql",
  "sh",
  "svg",
  "env.example",
]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

const BINARY_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "zip",
  "gz",
  "tgz",
  "tar",
  "rar",
  "7z",
  "mp3",
  "mp4",
  "wav",
  "webm",
  "mov",
  "avi",
  "ico",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "exe",
  "bin",
  "dmg",
  "wasm",
  "heic",
  "heif",
  "avif",
  "bmp",
  "tif",
  "tiff",
]);

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  gz: "application/gzip",
  json: "application/json",
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  ts: "text/typescript",
  tsx: "text/tsx",
  jsx: "text/jsx",
  py: "text/x-python",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  csv: "text/csv",
  yaml: "text/yaml",
  yml: "text/yaml",
  xml: "application/xml",
  sql: "application/sql",
  sh: "text/x-sh",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  "env.example": "text/plain",
};

export type ClassifiedFile = {
  name: string;
  content: string;
  encoding: FileEncoding;
  mimeType: string;
  size: number;
  extractedText?: string;
};

export function uploadTooLarge(size: number): boolean {
  return !Number.isFinite(size) || size > MAX_UPLOAD_BYTES;
}

export function extensionOf(name: string): string {
  const base = name.trim().replace(/\\/g, "/").split("/").pop() ?? "";
  const lower = base.toLowerCase();
  if (lower.endsWith(".env.example")) return "env.example";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function decodeBase64(value: string): Uint8Array {
  const clean = value.replace(/\s+/g, "");
  if (!clean) return new Uint8Array();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function fileKind(file: Pick<ProjectFile, "encoding" | "mimeType">): "text" | "image" | "binary" {
  if (file.encoding !== "base64") return "text";
  if (file.mimeType?.startsWith("image/") && file.mimeType !== "image/svg+xml") return "image";
  return "binary";
}

export function isImageFile(file: Pick<ProjectFile, "encoding" | "mimeType">): boolean {
  return fileKind(file) === "image";
}

export function isBinaryFile(file: Pick<ProjectFile, "encoding" | "mimeType">): boolean {
  return file.encoding === "base64";
}

export function storedBytes(file: Pick<ProjectFile, "content" | "encoding">): Uint8Array {
  if (file.encoding === "base64") {
    const payload = file.content.startsWith("data:") ? file.content.slice(file.content.indexOf(",") + 1) : file.content;
    return decodeBase64(payload);
  }
  return new TextEncoder().encode(file.content);
}

export function formatBytes(size: number, locale: Locale = "es"): string {
  const safe = Number.isFinite(size) && size > 0 ? size : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const value = safe < 1024 * 1024 ? safe / 1024 : safe / (1024 * 1024);
  const suffix = safe < 1024 * 1024 ? "KB" : "MB";
  const digits = value >= 10 ? 0 : 1;
  const text = value.toLocaleString(locale === "en" ? "en-US" : "es-ES", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
  return `${text} ${suffix}`;
}

function byteSize(file: Pick<ProjectFile, "content" | "encoding" | "size">): number {
  if (typeof file.size === "number" && Number.isFinite(file.size)) return file.size;
  try {
    return storedBytes(file).length;
  } catch {
    return 0;
  }
}

/** Text the leader and workers may see. Binary payloads stay out of the prompt. */
export function modelViewOfFile(file: ProjectFile, locale: Locale): string {
  if (file.encoding !== "base64") return file.content;
  const size = formatBytes(byteSize(file), locale);
  const type = file.mimeType || (locale === "en" ? "binary" : "binario");
  if (fileKind(file) === "image") {
    return locale === "en"
      ? `[Image: ${file.name}, ${type}, ${size}. Stored with the project and included in downloads. The image bytes are not inlined.]`
      : `[Imagen: ${file.name}, ${type}, ${size}. Guardada en el proyecto e incluida en las descargas. Los bytes de la imagen no van en este texto.]`;
  }
  if ((file.mimeType === "application/pdf" || extensionOf(file.name) === "pdf") && file.extractedText?.trim()) {
    const header =
      locale === "en"
        ? `[PDF: ${file.name}, ${type}, ${size}. Extracted text:]`
        : `[PDF: ${file.name}, ${type}, ${size}. Texto extraído:]`;
    return `${header}\n${file.extractedText.trim()}`;
  }
  return locale === "en"
    ? `[File: ${file.name}, ${type}, ${size}. Stored with the project and included in downloads. No readable text.]`
    : `[Archivo: ${file.name}, ${type}, ${size}. Guardado en el proyecto e incluido en las descargas. No hay texto legible.]`;
}

export function zipEntryForStored(file: Pick<ProjectFile, "name" | "content" | "encoding">): ZipEntry {
  if (file.encoding === "base64") return { name: file.name, content: "", bytes: storedBytes(file) };
  return { name: file.name, content: file.content };
}

export function writeMeta(file: Pick<ClassifiedFile, "encoding" | "mimeType" | "size" | "extractedText">): FileWriteMeta {
  return {
    ...(file.encoding === "base64" ? { encoding: "base64" } : {}),
    mimeType: file.mimeType,
    size: file.size,
    ...(file.extractedText ? { extractedText: file.extractedText } : {}),
  };
}

function mimeFor(ext: string, hint: string, binary: boolean): string {
  const known = MIME_BY_EXT[ext];
  if (known) return known;
  const clean = hint.split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean && clean !== "application/octet-stream") return clean.slice(0, 160);
  return binary ? "application/octet-stream" : "text/plain";
}

function decodeUtf8(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    let text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (text.includes("\u0000")) return null;
    let controls = 0;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code === 9 || code === 10 || code === 13) continue;
      if (code < 32) controls += 1;
    }
    if (text.length > 0 && controls / text.length > 0.02) return null;
    return text;
  } catch {
    return null;
  }
}

function baseName(name: string): string {
  const base = name.trim().replace(/\\/g, "/").split("/").pop()?.replace(/[\u0000-\u001f]/g, "").trim() ?? "";
  return (base || "archivo").slice(0, 120);
}

export async function classifyUpload(name: string, bytes: Uint8Array, mimeHint = ""): Promise<ClassifiedFile> {
  const safe = baseName(name);
  const ext = extensionOf(safe);
  const size = bytes.byteLength;

  if (IMAGE_EXTENSIONS.has(ext)) {
    const mimeType = mimeFor(ext, mimeHint, true);
    return {
      name: safe,
      content: `data:${mimeType};base64,${bytesToBase64(bytes)}`,
      encoding: "base64",
      mimeType,
      size,
    };
  }

  if (ext === "pdf") {
    const extractedText = await extractPdfText(bytes);
    return {
      name: safe,
      content: bytesToBase64(bytes),
      encoding: "base64",
      mimeType: "application/pdf",
      size,
      ...(extractedText ? { extractedText } : {}),
    };
  }

  const forcedBinary = BINARY_EXTENSIONS.has(ext);
  const text = forcedBinary ? null : decodeUtf8(bytes);
  const preferText = TEXT_EXTENSIONS.has(ext) || (!forcedBinary && text !== null);
  if (preferText && text !== null) {
    return {
      name: safe,
      content: text,
      encoding: "utf8",
      mimeType: mimeFor(ext, mimeHint, false),
      size,
    };
  }

  return {
    name: safe,
    content: bytesToBase64(bytes),
    encoding: "base64",
    mimeType: mimeFor(ext, mimeHint, true),
    size,
  };
}
