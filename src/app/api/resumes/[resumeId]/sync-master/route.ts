import { currentSession } from "@/lib/auth/service";
import { syncResumeCoreFactsToMaster } from "@/lib/db/resumes";

export const runtime = "nodejs";

type Context = { params: Promise<{ resumeId: string }> };

export async function POST(_: Request, { params }: Context) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to sync resume facts." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "Only candidate accounts can sync resume facts." }, { status: 403 });
  try {
    const { resumeId } = await params;
    return Response.json(await syncResumeCoreFactsToMaster(user, resumeId));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not sync those career facts." }, { status: 400 });
  }
}
