import { currentSession } from "@/lib/auth/service";
import { listResumeRevisions, restoreResumeRevision } from "@/lib/db/resumes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ resumeId: string }> };

export async function GET(_: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to view version history." }, { status: 401 });
  try {
    const { resumeId } = await params;
    return Response.json({ revisions: await listResumeRevisions(user, resumeId) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "That version history is not available." }, { status: 404 });
  }
}

export async function POST(request: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to restore a version." }, { status: 401 });
  try {
    const { resumeId } = await params;
    const input = await request.json() as { revisionId?: unknown; expectedUpdatedAt?: unknown };
    if (typeof input.revisionId !== "string" || !input.revisionId) return Response.json({ error: "Choose a version to restore." }, { status: 400 });
    if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string") return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    return Response.json(await restoreResumeRevision(user, resumeId, input.revisionId, input.expectedUpdatedAt));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not restore that version." }, { status: 400 });
  }
}
