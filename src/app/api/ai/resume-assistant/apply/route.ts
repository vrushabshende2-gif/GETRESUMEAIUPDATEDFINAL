import { sanitizeResumeAssistantProposal, type ResumeAssistantProposal } from "@/lib/ai/contracts";
import { getAiGenerationForUser } from "@/lib/ai/gateway";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser, saveResume } from "@/lib/db/resumes";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to apply an assistant proposal." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "Only candidate accounts can edit resumes." }, { status: 403 });
  try {
    const input = await request.json() as { resumeId?: unknown; traceId?: unknown; expectedUpdatedAt?: unknown };
    if (typeof input.resumeId !== "string" || !input.resumeId || typeof input.traceId !== "string" || !input.traceId) return Response.json({ error: "Choose a saved resume and assistant suggestion." }, { status: 400 });
    const sourceResume = await getResumeForUser(user, input.resumeId);
    const stored = await getAiGenerationForUser<unknown>(user.id, input.resumeId, input.traceId, "resume_assistant");
    const proposal: ResumeAssistantProposal = sanitizeResumeAssistantProposal(stored, sourceResume);
    if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string") return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    const result = await saveResume(user, input.resumeId, { ...sourceResume, ...proposal.draft }, "Applied AI assistant proposal", { expectedUpdatedAt: input.expectedUpdatedAt });
    return Response.json({ resume: result.resume, updatedAt: result.updatedAt, revisionCreated: result.revisionCreated, message: proposal.message });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not apply that assistant proposal." }, { status: 400 });
  }
}
