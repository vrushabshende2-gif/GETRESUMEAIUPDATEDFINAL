import { enqueueResumeAssistantGeneration } from "@/lib/ai/queued-tasks";
import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser } from "@/lib/db/resumes";

export const runtime = "nodejs";

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
}

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to use the resume assistant." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "The resume assistant is available to candidate accounts." }, { status: 403 });
  if (!(await consumeRateLimit("resume-assistant:" + user.id + ":" + clientKey(request), 5, 60_000))) return Response.json({ error: "Too many assistant requests. Try again in a minute." }, { status: 429 });
  try {
    const input = await request.json() as { resumeId?: unknown; jobDescription?: unknown; message?: unknown };
    if (typeof input.resumeId !== "string" || !input.resumeId || typeof input.message !== "string" || input.message.trim().length < 3 || input.message.length > 1600) {
      return Response.json({ error: "Ask a clear resume question between 3 and 1,600 characters." }, { status: 400 });
    }
    if (typeof input.jobDescription !== "string" || input.jobDescription.length > 20_000) return Response.json({ error: "The target job description is too long." }, { status: 400 });
    const sourceResume = await getResumeForUser(user, input.resumeId);
    const generation = await enqueueResumeAssistantGeneration({ userId: user.id, resume: sourceResume, jobDescription: input.jobDescription.trim(), userMessage: input.message.trim() });
    if (generation.status === "complete" && generation.value) {
      return Response.json({ assistant: { message: generation.value.message, changes: generation.value.changes }, generation: { traceId: generation.id, cached: true } });
    }
    return Response.json({ generation: { traceId: generation.id, status: generation.status } }, {
      status: generation.status === "failed" ? 502 : 202,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not prepare an assistant proposal.";
    return Response.json({ error: message }, { status: message.startsWith("AI is not configured") ? 503 : 502 });
  }
}
