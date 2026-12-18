import { serverKeyFlags } from "@/lib/server-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    {
      localMode: true,
      serverKeys: serverKeyFlags(process.env),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
