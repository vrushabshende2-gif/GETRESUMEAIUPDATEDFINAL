import { currentSession } from "@/lib/auth/service";
import { createResumeBranch, getResumeWorkspace } from "@/lib/db/resumes";
import { parseResumeTarget } from "@/lib/resume-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view your resume workspace." }, { status: 401 });
  return Response.json(await getResumeWorkspace(user), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to create a tailored resume." }, { status: 401 });
  try {
    const input = await request.json() as { name?: unknown; parentResumeId?: unknown; targetJobId?: unknown; target?: unknown; expectedUpdatedAt?: unknown };
    if (input.name !== undefined && (typeof input.name !== "string" || input.name.trim().length > 100)) {
      return Response.json({ error: "Use a resume name up to 100 characters." }, { status: 400 });
    }
    if (input.parentResumeId !== undefined && typeof input.parentResumeId !== "string") {
      return Response.json({ error: "The selected source resume is not valid." }, { status: 400 });
    }
    if (input.targetJobId !== undefined && input.targetJobId !== null && typeof input.targetJobId !== "string") {
      return Response.json({ error: "The target job is not valid." }, { status: 400 });
    }
    if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string") return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    return Response.json(await createResumeBranch(user, {
      name: input.name,
      parentResumeId: input.parentResumeId,
      targetJobId: input.targetJobId,
      target: input.target === undefined ? undefined : parseResumeTarget(input.target),
      expectedUpdatedAt: input.expectedUpdatedAt,
    }), { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not create that tailored resume." }, { status: 400 });
  }
}
