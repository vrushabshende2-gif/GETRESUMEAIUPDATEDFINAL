import { enqueueResumeDraftGeneration } from "@/lib/ai/jobs";
import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser } from "@/lib/db/resumes";
import { isValidJobDescription, jobDescriptionRequirement } from "@/lib/job-description";

export const runtime = "nodejs";

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
}

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to generate a tailored draft." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "Resume generation is available to candidate accounts." }, { status: 403 });
  if (!(await consumeRateLimit(user.id + ":" + clientKey(request)))) {
    return Response.json({ error: "Too many AI requests. Try again in a minute." }, { status: 429 });
  }
  try {
    const input = await request.json() as { resumeId?: unknown; jobDescription?: unknown };
    if (typeof input.resumeId !== "string" || !input.resumeId || !isValidJobDescription(input.jobDescription)) {
      return Response.json({ error: `Provide a saved resume. ${jobDescriptionRequirement}` }, { status: 400 });
    }
    const sourceResume = await getResumeForUser(user, input.resumeId);
    const generation = await enqueueResumeDraftGeneration({ userId: user.id, resume: sourceResume, jobDescription: input.jobDescription.trim() });
    if (generation.status === "complete" && generation.resume) {
      return Response.json({ resume: generation.resume, generation: { traceId: generation.id, cached: true } }, { status: 200 });
    }
    return Response.json({ generation: { traceId: generation.id, status: generation.status } }, {
      status: generation.status === "failed" ? 502 : 202,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not generate a resume draft.";
    const status = message.startsWith("AI is not configured") ? 503 : 502;
    return Response.json({ error: message }, { status });
  }
}
