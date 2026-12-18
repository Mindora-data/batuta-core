import { translate, type Locale, type MessageKey } from "@/lib/i18n";

/**
 * Turns what an AI provider says when something fails into one plain sentence with a next step.
 * Unknown messages pass through unchanged, so nothing is hidden.
 */
export function friendlyProviderError(raw: string | undefined | null, locale: Locale, name: string): string {
  const message = (raw ?? "").trim();
  if (!message) return message;
  const key = classify(message);
  return key ? translate(locale, key, { name }) : message;
}

function classify(message: string): MessageKey | null {
  const text = message.toLowerCase();
  if (/incorrect api key|invalid api key|invalid_api_key|api key not valid|invalid x-api-key|x-api-key|authentication[_ ]?(error|failed)|unauthorized|permission_denied|\b401\b/.test(text)) return "errKeyInvalid";
  if (/insufficient_quota|exceeded your current quota|credit balance is too low|billing|out of credits|no credits|payment required|\b402\b/.test(text)) return "errNoQuota";
  if (/rate[_ ]?limit|too many requests|resource_exhausted|\b429\b/.test(text)) return "errRateLimit";
  if (/model[^.]{0,60}(not found|does not exist|is not available|not supported)|no such model|unknown model/.test(text)) return "errModelMissing";
  if (/overloaded|temporarily unavailable|service unavailable|\b50[234]\b|capacity/.test(text)) return "errBusy";
  return null;
}

export type KeyCheckVerdict = "ok" | "rejected" | "unchecked";

const NETWORK = /fetch failed|network|timed? ?out|timeout|econn|enotfound|etimedout|socket|offline|failed to fetch/i;

/**
 * What to do with a key after asking the provider about it.
 * ok: it works. rejected: the provider says no, so it is not stored as ready.
 * unchecked: the check could not run (network, provider busy, rate limit, no balance): keep it, marked as not checked.
 */
export function keyCheckVerdict(input: { ok: boolean; status: number; error?: string | null }): KeyCheckVerdict {
  if (input.ok) return "ok";
  if (input.status === 0) return "unchecked";
  const error = (input.error ?? "").trim();
  const key = classify(error);
  if (key === "errKeyInvalid") return "rejected";
  if (key === "errNoQuota" || key === "errRateLimit" || key === "errBusy") return "unchecked";
  if (NETWORK.test(error)) return "unchecked";
  if (input.status >= 500) return "unchecked";
  return "rejected";
}
