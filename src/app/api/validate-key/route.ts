import { defaultModelFor } from "@/lib/catalog";
import { apiMessage, localeFromHeader } from "@/lib/i18n";
import { complete } from "@/lib/providers";
import { redactSecrets } from "@/lib/redact";
import { isCatalogProvider } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const locale = localeFromHeader(request.headers.get("accept-language"));
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: apiMessage(locale, "badJson") }, { status: 400 });
  }
  const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const provider = typeof record.provider === "string" ? record.provider.trim() : "";
  const apiKey = typeof record.apiKey === "string" ? record.apiKey.trim() : "";
  if (!isCatalogProvider(provider)) {
    return Response.json({ ok: false, error: apiMessage(locale, "unknownProvider") }, { status: 400 });
  }
  if (!apiKey) {
    return Response.json({ ok: false, error: apiMessage(locale, "missingKey") }, { status: 400 });
  }
  const model = typeof record.model === "string" && record.model.trim() ? record.model.trim() : defaultModelFor(provider, []);
  try {
    await complete(
      {
        provider,
        model,
        apiKey,
        messages: [{ role: "user", content: "ok" }],
        maxTokens: 4,
      },
      fetch,
      locale,
      { maxAttempts: 1 },
    );
    return Response.json({ ok: true });
  } catch (error) {
    const raw = error instanceof Error ? error.message : apiMessage(locale, "unknown");
    return Response.json({ ok: false, error: redactSecrets(raw, [apiKey]) }, { status: 400 });
  }
}
