import { currentSession } from "@/lib/auth/service";
import { postRecruiterJob } from "@/lib/recruiting/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user || (user.role !== "recruiter" && user.role !== "admin")) return Response.json({ error: "Recruiter access is required." }, { status: 403 });
  try {
    const input = await request.json() as { title?: unknown; company?: unknown; location?: unknown; description?: unknown; employmentType?: unknown };
    if (typeof input.title !== "string" || typeof input.company !== "string" || typeof input.location !== "string" || typeof input.description !== "string" || (input.employmentType !== undefined && typeof input.employmentType !== "string")) return Response.json({ error: "Enter the required job details." }, { status: 400 });
    return Response.json({ job: await postRecruiterJob(user, { title: input.title, company: input.company, location: input.location, description: input.description, employmentType: input.employmentType }) }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not publish this role." }, { status: 400 });
  }
}
