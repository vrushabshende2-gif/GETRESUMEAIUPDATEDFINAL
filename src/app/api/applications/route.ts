import { currentSession } from "@/lib/auth/service";
import { submitCandidateApplication } from "@/lib/recruiting/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user || user.role !== "candidate") return Response.json({ error: "Candidate access is required." }, { status: 403 });
  try {
    const input = await request.json() as { jobId?: unknown; resumeId?: unknown; expectedUpdatedAt?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId || (input.resumeId !== undefined && typeof input.resumeId !== "string")) {
      return Response.json({ error: "Choose an open job and a valid resume." }, { status: 400 });
    }
    if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string") return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    return Response.json({ application: await submitCandidateApplication(user, { jobId: input.jobId, resumeId: input.resumeId, expectedUpdatedAt: input.expectedUpdatedAt }) }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not submit that application." }, { status: 400 });
  }
}
