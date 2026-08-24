import type { ResumeAssistantProposal } from "@/lib/ai/contracts";
import { getQueuedAiGeneration } from "@/lib/ai/queued-tasks";
import { currentSession } from "@/lib/auth/service";
import { runOnePendingTaskFromRequest } from "@/lib/tasks/request-runner";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ generationId: string }> }) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to check an assistant proposal." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "The resume assistant is available to candidate accounts." }, { status: 403 });
  const { generationId } = await context.params;
  await runOnePendingTaskFromRequest();
  const generation = await getQueuedAiGeneration<ResumeAssistantProposal>(user.id, generationId, "resume_assistant");
  if (!generation) return Response.json({ error: "That assistant proposal was not found." }, { status: 404 });
  if (generation.status === "failed") return Response.json({ error: "The assistant proposal could not be completed after retrying. Please try again." }, { status: 502 });
  const assistant = generation.value ? { message: generation.value.message, changes: generation.value.changes } : undefined;
  return Response.json({ generation: { id: generation.id, status: generation.status, assistant } }, { headers: { "Cache-Control": "no-store", "Retry-After": generation.status === "pending" ? "2" : "0" } });
}
