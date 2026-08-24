import { currentSession } from "@/lib/auth/service";
import { getCareerProfile, listCareerProfileSnapshots, saveCareerProfile, type CareerProfile } from "@/lib/db/resumes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isCareerProfile(value: unknown): value is CareerProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as Partial<CareerProfile>;
  const strings = (items: unknown) => Array.isArray(items) && items.every((item) => typeof item === "string" && item.trim().length <= 100);
  return typeof profile.headline === "string"
    && profile.headline.length <= 240
    && strings(profile.strengths)
    && Boolean(profile.preferences)
    && strings(profile.preferences?.roles)
    && strings(profile.preferences?.locations)
    && Array.isArray(profile.preferences?.workModes)
    && profile.preferences.workModes.every((mode) => mode === "remote" || mode === "hybrid" || mode === "onsite");
}

export async function GET() {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view your career profile." }, { status: 401 });
  const [profile, snapshots] = await Promise.all([getCareerProfile(user), listCareerProfileSnapshots(user)]);
  return Response.json({ profile, snapshots }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to update your career profile." }, { status: 401 });
  try {
    const input = await request.json() as { profile?: unknown };
    if (!isCareerProfile(input.profile)) return Response.json({ error: "The career profile format is not valid." }, { status: 400 });
    return Response.json(await saveCareerProfile(user, input.profile));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not save your career profile." }, { status: 400 });
  }
}
