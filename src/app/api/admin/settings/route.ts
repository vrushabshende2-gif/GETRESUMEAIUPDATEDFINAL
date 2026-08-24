import { currentSession } from "@/lib/auth/service";
import { getPlatformSettings, updatePlatformSettings } from "@/lib/admin/management";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view platform settings." }, { status: 401 });
  try {
    return Response.json({ settings: await getPlatformSettings(user) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Platform administrator access is required." }, { status: 403 });
  }
}

export async function PATCH(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to manage platform settings." }, { status: 401 });
  try {
    const input = await request.json() as { marketplaceDiscoveryEnabled?: unknown };
    if (typeof input.marketplaceDiscoveryEnabled !== "boolean") return Response.json({ error: "Provide marketplace discovery status." }, { status: 400 });
    return Response.json({ settings: await updatePlatformSettings(user, { marketplaceDiscoveryEnabled: input.marketplaceDiscoveryEnabled }) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not update platform settings." }, { status: 403 });
  }
}
