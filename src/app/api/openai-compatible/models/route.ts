import { isRecord } from "@/lib/complete-body";
import { localeFromHeader } from "@/lib/i18n";
import { discoverOpenAIModels } from "@/lib/openai-compatible";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * «Servidor propio (LM Studio, vLLM…)»: lists the models served by an OpenAI-compatible server.
 * Batuta Core runs on the person's own machine, so loopback and LAN servers are reachable here.
 */
export async function POST(request: Request) {
  const locale = localeFromHeader(request.headers.get("accept-language"));
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!isRecord(body)) return Response.json({ ok: false, error: "bad request", manual: false }, { status: 400 });
  const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl : "";
  const apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
  const result = await discoverOpenAIModels(baseUrl, apiKey, locale);
  return Response.json(result, { status: result.ok ? 200 : 400, headers: { "cache-control": "no-store" } });
}
