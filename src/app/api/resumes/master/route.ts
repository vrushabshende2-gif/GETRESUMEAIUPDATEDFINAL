import { currentSession } from "@/lib/auth/service";
import { isResumeDocument } from "@/lib/ai/contracts";
import { saveMasterResume } from "@/lib/db/resumes";

export const runtime = "nodejs";

export async function PUT(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to save a resume." }, { status: 401 });
  try {
    const input = await request.json() as { resume?: unknown };
    if (!isResumeDocument(input.resume)) return Response.json({ error: "The resume format is not valid." }, { status: 400 });
    const saved = await saveMasterResume(user, input.resume);
    return Response.json(saved);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not save your resume." }, { status: 400 });
  }
}
