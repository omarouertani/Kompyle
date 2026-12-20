import { managedCloudflare } from "@/lib/cloudflare-server";

export function GET() {
  return Response.json({ cloudflare: !!managedCloudflare() }, { headers: { "Cache-Control": "no-store" } });
}
