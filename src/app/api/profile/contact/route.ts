import { currentSession } from "@/lib/auth/service";
import { getProfileContact, saveProfileContact, type ProfileContact } from "@/lib/db/resumes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isProfileContact(value: unknown): value is ProfileContact {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ProfileContact>;
  return typeof candidate.phoneCountryCode === "string"
    && typeof candidate.phoneNationalNumber === "string"
    && typeof candidate.address === "string"
    && typeof candidate.linkedin === "string"
    && typeof candidate.github === "string"
    && typeof candidate.website === "string";
}

export async function GET() {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view your contact profile." }, { status: 401 });
  return Response.json({ contact: await getProfileContact(user) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to update your contact profile." }, { status: 401 });
  try {
    const input = await request.json() as { contact?: unknown };
    if (!isProfileContact(input.contact)) return Response.json({ error: "The contact details are not valid." }, { status: 400 });
    return Response.json(await saveProfileContact(user, input.contact));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not update your contact profile." }, { status: 400 });
  }
}
