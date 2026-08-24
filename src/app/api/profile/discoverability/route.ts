import { currentSession, updateDiscoverability } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function PATCH(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to update profile visibility." }, { status: 401 });
  try {
    const input = await request.json() as { isDiscoverable?: unknown };
    if (typeof input.isDiscoverable !== "boolean") return Response.json({ error: "Choose a valid visibility setting." }, { status: 400 });
    return Response.json({ isDiscoverable: await updateDiscoverability(user, input.isDiscoverable) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not update visibility." }, { status: 400 });
  }
}
