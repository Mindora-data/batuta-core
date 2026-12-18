export type UrlRejectReason = "format" | "https" | "host";

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: UrlRejectReason };

export class UnsafeUrlError extends Error {
  readonly reason: UrlRejectReason;

  constructor(reason: UrlRejectReason = "host") {
    super("Esa URL no es segura. Usa https y un host público.");
    this.name = "UnsafeUrlError";
    this.reason = reason;
  }
}

const BLOCKED_NAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.google.internal",
  "metadata.google.com",
  "instance-data",
]);

function stripBrackets(host: string): string {
  if (host.startsWith("[") && host.endsWith("]")) return host.slice(1, -1);
  return host;
}

function parseIPv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const value = Number(part);
    if (!Number.isInteger(value) || value > 255) return null;
    nums.push(value);
  }
  return nums;
}

function isPublicIPv4(host: string): boolean {
  const nums = parseIPv4(host);
  if (!nums) return false;
  const [a, b] = nums;
  if (a === 10 || a === 127 || a === 0) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a >= 224) return false;
  return true;
}

function ipv4FromMapped(host: string): string | null {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(host);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1], 16);
  const lo = Number.parseInt(hex[2], 16);
  if (!Number.isInteger(hi) || !Number.isInteger(lo) || hi > 0xffff || lo > 0xffff) return null;
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

function isBlockedIPv6(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  const mapped = ipv4FromMapped(lower);
  if (mapped) return !isPublicIPv4(mapped);
  if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
  if (/^f[cd][0-9a-f]{0,2}:/.test(lower)) return true;
  if (/^ff[0-9a-f]{0,2}:/.test(lower)) return true;
  if (!/^[0-9a-f:]+$/.test(lower)) return true;
  return false;
}

/** True for private, loopback, link-local, CGNAT, metadata, and mapped addresses. */
export function isBlockedIp(address: string): boolean {
  const host = stripBrackets(address.toLowerCase()).split("%")[0]?.trim() ?? "";
  if (!host) return true;
  if (host.includes(":")) return isBlockedIPv6(host);
  if (/^[0-9.]+$/.test(host)) return !isPublicIPv4(host);
  return true;
}

function isIpLiteral(hostname: string): boolean {
  const host = stripBrackets(hostname.toLowerCase());
  return host.includes(":") || /^[0-9.]+$/.test(host);
}

export type HostLookup = (hostname: string) => Promise<ReadonlyArray<{ address: string }>>;

/**
 * Resolves a public https base URL and rejects any DNS answer that lands on a
 * non-public address. IP literals are classified directly and are not looked up.
 */
export async function assertResolvedPublicHttpsUrl(raw: string, lookup: HostLookup): Promise<string> {
  const checked = checkPublicHttpsBaseUrl(raw);
  if (!checked.ok) throw new UnsafeUrlError(checked.reason);
  const hostname = new URL(checked.url).hostname;
  if (isIpLiteral(hostname)) return checked.url;
  let records: ReadonlyArray<{ address: string }>;
  try {
    records = await lookup(hostname);
  } catch {
    throw new UnsafeUrlError("host");
  }
  if (!records.length) throw new UnsafeUrlError("host");
  for (const record of records) {
    if (!record?.address || isBlockedIp(record.address)) throw new UnsafeUrlError("host");
  }
  return checked.url;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = stripBrackets(hostname.toLowerCase()).replace(/\.$/, "");
  if (!host || host.length > 253) return true;
  if (BLOCKED_NAMES.has(host)) return true;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^\d+$/.test(host)) return true;
  if (host.includes(":")) return isBlockedIPv6(host);
  if (/^[0-9.]+$/.test(host)) return !isPublicIPv4(host);
  if (!/^[a-z0-9.-]+$/.test(host)) return true;
  if (host.startsWith(".") || host.endsWith(".") || host.includes("..")) return true;
  return false;
}

export function checkPublicHttpsBaseUrl(raw: string): UrlCheck {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300 || /\s/.test(trimmed)) return { ok: false, reason: "format" };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: "format" };
  }
  if (url.username || url.password || url.search || url.hash) return { ok: false, reason: "format" };
  if (url.protocol !== "https:") return { ok: false, reason: "https" };
  if (isBlockedHostname(url.hostname)) return { ok: false, reason: "host" };
  const path = url.pathname.replace(/\/+$/, "");
  return { ok: true, url: `${url.origin}${path}` };
}

export function assertPublicHttpsBaseUrl(raw: string): string {
  const checked = checkPublicHttpsBaseUrl(raw);
  if (!checked.ok) throw new UnsafeUrlError(checked.reason);
  return checked.url;
}
