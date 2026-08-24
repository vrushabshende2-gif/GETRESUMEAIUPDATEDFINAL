import { currentSession } from "@/lib/auth/service";
import { createReviewShare } from "@/lib/db/resumes";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to create a review link." }, { status: 401 });
  try {
    const input = await request.json().catch(() => ({})) as { resumeId?: unknown };
    if (input.resumeId !== undefined && typeof input.resumeId !== "string") return Response.json({ error: "The selected resume is not valid." }, { status: 400 });
    const token = await createReviewShare(user, input.resumeId);
    return Response.json({ url: "/review/" + token });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not create a review link." }, { status: 400 });
  }
}
