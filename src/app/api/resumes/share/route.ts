import { currentSession } from "@/lib/auth/service";
import { createReviewShare, listReviewShares, revokeReviewShare } from "@/lib/db/resumes";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to manage review links." }, { status: 401 });
  const resumeId = new URL(request.url).searchParams.get("resumeId");
  if (!resumeId) return Response.json({ error: "Choose a resume." }, { status: 400 });
  try {
    return Response.json({ shares: await listReviewShares(user, resumeId) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "That resume is not available." }, { status: 404 });
  }
}

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to create a review link." }, { status: 401 });
  try {
    const input = await request.json() as { resumeId?: unknown; days?: unknown; showContact?: unknown; expectedUpdatedAt?: unknown };
    if (input.resumeId !== undefined && typeof input.resumeId !== "string") return Response.json({ error: "The selected resume is not valid." }, { status: 400 });
    if (input.days !== undefined && input.days !== 1 && input.days !== 7 && input.days !== 30) return Response.json({ error: "Choose a link expiry of 1, 7, or 30 days." }, { status: 400 });
    if (input.showContact !== undefined && typeof input.showContact !== "boolean") return Response.json({ error: "Choose whether to include contact details." }, { status: 400 });
    if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string") return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    const token = await createReviewShare(user, input.resumeId, { days: input.days, showContact: input.showContact, expectedUpdatedAt: input.expectedUpdatedAt });
    return Response.json({ url: "/review/" + token });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not create a review link." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to revoke a review link." }, { status: 401 });
  try {
    const { resumeId, shareId } = await request.json() as { resumeId?: unknown; shareId?: unknown };
    if (typeof resumeId !== "string" || typeof shareId !== "string") return Response.json({ error: "Choose a review link." }, { status: 400 });
    await revokeReviewShare(user, resumeId, shareId);
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The link could not be revoked." }, { status: 400 });
  }
}
