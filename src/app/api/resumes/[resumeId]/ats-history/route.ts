import { listAtsScoreHistory, recordAtsScore } from "@/lib/ats-history";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser } from "@/lib/db/resumes";
import { isValidJobDescription, jobDescriptionRequirement } from "@/lib/job-description";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ resumeId: string }> };

export async function GET(_: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view ATS history." }, { status: 401 });
  const { resumeId } = await params;
  try {
    await getResumeForUser(user, resumeId);
    return Response.json({ entries: await listAtsScoreHistory(user, resumeId) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "ATS history is unavailable." }, { status: 404 });
  }
}

export async function POST(request: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to save ATS history." }, { status: 401 });
  const { resumeId } = await params;
  try {
    const input = await request.json() as { jobDescription?: unknown };
    if (!isValidJobDescription(input.jobDescription)) {
      return Response.json({ error: jobDescriptionRequirement }, { status: 400 });
    }
    return Response.json({ entry: await recordAtsScore(user, await getResumeForUser(user, resumeId), input.jobDescription.trim()) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not save ATS history." }, { status: 400 });
  }
}
