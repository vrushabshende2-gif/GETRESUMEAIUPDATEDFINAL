import { sanitizeInterviewAnswerFeedback } from "@/lib/ai/contracts";
import { generateInterviewAnswerFeedback } from "@/lib/ai/career";
import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser } from "@/lib/db/resumes";
import { isValidJobDescription, jobDescriptionRequirement } from "@/lib/job-description";

export const runtime = "nodejs";

function validQuestion(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 12 && value.trim().length <= 900;
}

function validAnswer(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 40 && value.trim().length <= 4_000;
}

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to receive interview-practice feedback." }, { status: 401 });
  if (user.role !== "candidate") return Response.json({ error: "Interview-practice feedback is available to candidate accounts." }, { status: 403 });
  if (!(await consumeRateLimit("interview-feedback:" + user.id, 6, 5 * 60_000))) {
    return Response.json({ error: "Too many feedback requests. Try again in a few minutes." }, { status: 429 });
  }
  try {
    const input = await request.json() as { resumeId?: unknown; jobDescription?: unknown; question?: unknown; answer?: unknown };
    if (typeof input.resumeId !== "string" || !isValidJobDescription(input.jobDescription)) {
      return Response.json({ error: "Provide a saved resume. " + jobDescriptionRequirement }, { status: 400 });
    }
    if (!validQuestion(input.question) || !validAnswer(input.answer)) {
      return Response.json({ error: "Use an interview question and a draft answer of at least 40 characters." }, { status: 400 });
    }
    const generated = await generateInterviewAnswerFeedback({
      userId: user.id,
      resume: await getResumeForUser(user, input.resumeId),
      jobDescription: input.jobDescription.trim(),
      question: input.question.trim(),
      answer: input.answer.trim(),
    });
    return Response.json({
      feedback: sanitizeInterviewAnswerFeedback(generated.value),
      generation: { traceId: generated.traceId, cached: generated.cached, promptVersion: generated.promptVersion, model: generated.model },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not review that practice answer.";
    return Response.json({ error: message }, { status: message.startsWith("AI is not configured") ? 503 : 502 });
  }
}
