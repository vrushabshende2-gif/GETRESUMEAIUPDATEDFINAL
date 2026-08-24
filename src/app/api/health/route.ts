import { isEmailConfigured } from "@/lib/email/resend";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  let database = "healthy";
  try {
    db.prepare("SELECT 1 AS healthy").get();
  } catch {
    database = "unavailable";
  }
  const healthy = database === "healthy";
  return Response.json({
    status: healthy ? "healthy" : "degraded",
    services: {
      database,
      ai: Boolean(process.env.GEMINI_API_KEY) ? "configured" : "not-configured",
      email: isEmailConfigured() ? "configured" : "not-configured",
      taskRunner: process.env.TASK_RUNNER_SECRET ? "configured" : "not-configured",
    },
  }, { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
