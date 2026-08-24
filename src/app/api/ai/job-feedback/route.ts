import { enqueueJobFeedbackGeneration } from "@/lib/ai/queued-tasks";
import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { currentSession } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to review a job description." }, { status: 401 });
  if (user.role !== "recruiter" && user.role !== "admin") return Response.json({ error: "Job-description feedback is available to recruiter accounts." }, { status: 403 });
  if (!(await consumeRateLimit("job-feedback:" + user.id, 4, 5 * 60_000))) return Response.json({ error: "Too many AI requests. Try again in a few minutes." }, { status: 429 });
  try {
    const input = await request.json() as { description?: unknown };
    if (typeof input.description !== "string" || input.description.trim().length < 80 || input.description.length > 12_000) return Response.json({ error: "Provide a job description between 80 and 12,000 characters." }, { status: 400 });
    const generation = await enqueueJobFeedbackGeneration({ userId: user.id, jobDescription: input.description.trim() });
    if (generation.status === "complete" && generation.value) {
      return Response.json({ feedback: generation.value, generation: { traceId: generation.id, cached: true } });
    }
    return Response.json({ generation: { traceId: generation.id, status: generation.status } }, {
      status: generation.status === "failed" ? 502 : 202,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not review this job description.";
    return Response.json({ error: message }, { status: message.startsWith("AI is not configured") ? 503 : 502 });
  }
}
