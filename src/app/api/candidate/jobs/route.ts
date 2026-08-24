import { currentSession } from "@/lib/auth/service";
import { getCandidateJobFeed } from "@/lib/recruiting/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentSession();
  if (!user || user.role !== "candidate") return Response.json({ error: "Candidate access is required." }, { status: 403 });
  try {
    return Response.json(await getCandidateJobFeed(user), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not load your job matches." }, { status: 400 });
  }
}
