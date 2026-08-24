import { getResumeDraftGenerationStatus } from "@/lib/ai/jobs";
import { currentSession } from "@/lib/auth/service";
import { runOnePendingTaskFromRequest } from "@/lib/tasks/request-runner";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ generationId: string }> }) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to check generation status." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "Generation status is available to candidate accounts." }, { status: 403 });
  const { generationId } = await context.params;
  await runOnePendingTaskFromRequest();
  const status = await getResumeDraftGenerationStatus(user.id, generationId);
  if (!status) return Response.json({ error: "That generation was not found." }, { status: 404 });
  if (status.status === "failed") return Response.json({ error: "The generation could not be completed after retrying. Please try again." }, { status: 502 });
  return Response.json({ generation: status }, { headers: { "Cache-Control": "no-store", "Retry-After": status.status === "pending" ? "2" : "0" } });
}
