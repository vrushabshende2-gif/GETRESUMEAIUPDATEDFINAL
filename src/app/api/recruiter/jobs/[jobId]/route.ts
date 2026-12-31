import { currentSession } from "@/lib/auth/service";
import { manageRecruiterJob } from "@/lib/recruiting/service";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const user = await currentSession();
  if (!user || (user.role !== "recruiter" && user.role !== "admin")) return Response.json({ error: "Recruiter access is required." }, { status: 403 });
  try {
    const { jobId } = await params;
    const input = await request.json() as Record<string, unknown>;
    if (input.status === "draft" || input.status === "closed" || input.status === "published") return Response.json({ job: await manageRecruiterJob(user, jobId, { status: input.status }) });
    const { title, company, location, description, employmentType } = input;
    if (typeof title !== "string" || typeof company !== "string" || typeof location !== "string" || typeof description !== "string" || typeof employmentType !== "string") return Response.json({ error: "Enter the required job details." }, { status: 400 });
    return Response.json({ job: await manageRecruiterJob(user, jobId, { details: { title, company, location, description, employmentType } }) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not update that job." }, { status: 400 });
  }
}
