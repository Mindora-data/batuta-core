import { handleOllamaPullRequest } from "@/lib/ollama-pull";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleOllamaPullRequest(request);
}
