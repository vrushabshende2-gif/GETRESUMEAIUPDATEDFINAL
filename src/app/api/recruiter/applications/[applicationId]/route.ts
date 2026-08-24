import { currentSession } from "@/lib/auth/service";
import { updateApplicationStatus, type ApplicationStatus } from "@/lib/recruiting/service";

export const runtime = "nodejs";

type Context = { params: Promise<{ applicationId: string }> };

const allowedStatuses = new Set<ApplicationStatus>(["submitted", "reviewing", "interview", "offer", "rejected", "withdrawn"]);

export async function PATCH(request: Request, { params }: Context) {
  const user = await currentSession();
  if (!user || (user.role !== "recruiter" && user.role !== "admin")) return Response.json({ error: "Recruiter access is required." }, { status: 403 });
  try {
    const { applicationId } = await params;
    const input = await request.json() as { status?: unknown };
    if (typeof input.status !== "string" || !allowedStatuses.has(input.status as ApplicationStatus)) {
      return Response.json({ error: "Choose a valid pipeline status." }, { status: 400 });
    }
    return Response.json({ application: await updateApplicationStatus(user, applicationId, input.status as ApplicationStatus) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not update that application." }, { status: 400 });
  }
}
