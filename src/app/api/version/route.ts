import { APP_VERSION } from "@/lib/version";

/** Which deployment is serving right now. Clients compare it with the one that rendered their page. */
export async function GET() {
  return Response.json({ version: APP_VERSION }, { headers: { "Cache-Control": "no-store" } });
}
