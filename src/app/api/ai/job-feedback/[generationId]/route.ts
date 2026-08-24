import { getQueuedAiGeneration } from "@/lib/ai/queued-tasks";
import type { JobDescriptionFeedback } from "@/lib/ai/contracts";
import { currentSession } from "@/lib/auth/service";
import { runOnePendingTaskFromRequest } from "@/lib/tasks/request-runner";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ generationId: string }> }) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to check job-description feedback." }, { status: 401 });
  if (user.role !== "recruiter" && user.role !== "admin") return Response.json({ error: "Job-description feedback is available to recruiter accounts." }, { status: 403 });
  const { generationId } = await context.params;
  await runOnePendingTaskFromRequest();
  const generation = await getQueuedAiGeneration<JobDescriptionFeedback>(user.id, generationId, "job_feedback");
  if (!generation) return Response.json({ error: "That job-description review was not found." }, { status: 404 });
  if (generation.status === "failed") return Response.json({ error: "Job-description feedback could not be completed after retrying. Please try again." }, { status: 502 });
  return Response.json({ generation }, { headers: { "Cache-Control": "no-store", "Retry-After": generation.status === "pending" ? "2" : "0" } });
}
