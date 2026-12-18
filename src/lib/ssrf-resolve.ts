import { lookup } from "node:dns/promises";
import { assertResolvedPublicHttpsUrl } from "@/lib/ssrf";

/** Resolves every A/AAAA record and rejects private, loopback, link-local, and metadata answers. */
export function resolvePublicHttpsBaseUrl(raw: string): Promise<string> {
  return assertResolvedPublicHttpsUrl(raw, (hostname) => lookup(hostname, { all: true }));
}
