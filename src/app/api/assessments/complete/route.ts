import { currentSession } from "@/lib/auth/service";
import { gradeAssessment } from "@/lib/assessments/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to complete an assessment." }, { status: 401 });
  try {
    const input = await request.json() as { assessmentId?: unknown; answers?: unknown };
    if (typeof input.assessmentId !== "string" || !Array.isArray(input.answers) || input.answers.some((answer) => typeof answer !== "number")) return Response.json({ error: "Submit valid assessment answers." }, { status: 400 });
    return Response.json({ attempt: await gradeAssessment(user, input.assessmentId, input.answers) }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not score this assessment." }, { status: 400 });
  }
}
