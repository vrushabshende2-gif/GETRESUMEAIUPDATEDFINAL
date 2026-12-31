import { isResumeDocument } from "@/lib/ai/contracts";
import { currentSession } from "@/lib/auth/service";
import { getResumeEditingState, ResumeSaveConflict, saveResume } from "@/lib/db/resumes";
import { parseResumeTarget } from "@/lib/resume-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ resumeId: string }> };

export async function GET(_: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view a resume." }, { status: 401 });
  try {
    const { resumeId } = await params;
    return Response.json(await getResumeEditingState(user, resumeId), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "That resume is not available." }, { status: 404 });
  }
}

export async function PUT(request: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to save a resume." }, { status: 401 });
  try {
    const { resumeId } = await params;
    const input = await request.json() as { resume?: unknown; changeSummary?: unknown; target?: unknown; expectedUpdatedAt?: unknown };
    if (!isResumeDocument(input.resume)) return Response.json({ error: "The resume format is not valid." }, { status: 400 });
    if (input.changeSummary !== undefined && (typeof input.changeSummary !== "string" || input.changeSummary.length > 160)) {
      return Response.json({ error: "The change description is not valid." }, { status: 400 });
    }
    if (input.expectedUpdatedAt !== undefined && (typeof input.expectedUpdatedAt !== "string" || input.expectedUpdatedAt.length > 40)) return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    return Response.json(await saveResume(user, resumeId, input.resume, input.changeSummary, { expectedUpdatedAt: input.expectedUpdatedAt, target: input.target === undefined ? undefined : parseResumeTarget(input.target) }));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not save your resume." }, { status: error instanceof ResumeSaveConflict ? 409 : 400 });
  }
}
