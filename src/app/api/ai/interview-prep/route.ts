import { enqueueInterviewPrepGeneration } from "@/lib/ai/queued-tasks";
import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser } from "@/lib/db/resumes";
import { isValidJobDescription, jobDescriptionRequirement } from "@/lib/job-description";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to prepare for an interview." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "Interview preparation is available to candidate accounts." }, { status: 403 });
  if (!(await consumeRateLimit("interview-prep:" + user.id, 4, 5 * 60_000))) return Response.json({ error: "Too many AI requests. Try again in a few minutes." }, { status: 429 });
  try {
    const input = await request.json() as { resumeId?: unknown; jobDescription?: unknown };
    if (typeof input.resumeId !== "string" || !isValidJobDescription(input.jobDescription)) {
      return Response.json({ error: `Provide a saved resume. ${jobDescriptionRequirement}` }, { status: 400 });
    }
    const generation = await enqueueInterviewPrepGeneration({ userId: user.id, resume: await getResumeForUser(user, input.resumeId), jobDescription: input.jobDescription.trim() });
    if (generation.status === "complete" && generation.value) {
      return Response.json({ prep: generation.value, generation: { traceId: generation.id, cached: true } });
    }
    return Response.json({ generation: { traceId: generation.id, status: generation.status } }, {
      status: generation.status === "failed" ? 502 : 202,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not prepare interview questions.";
    return Response.json({ error: message }, { status: message.startsWith("AI is not configured") ? 503 : 502 });
  }
}
