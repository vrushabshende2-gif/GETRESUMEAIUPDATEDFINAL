import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { authenticateUser, EmailVerificationRequired } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  if (!(await consumeRateLimit("login:" + client, 6, 60_000))) return Response.json({ error: "Too many sign-in attempts. Please wait a minute." }, { status: 429 });
  try {
    const input = await request.json() as { email?: unknown; password?: unknown };
    if (typeof input.email !== "string" || typeof input.password !== "string") return Response.json({ error: "Enter your email and password." }, { status: 400 });
    const user = await authenticateUser(input.email, input.password);
    return Response.json({ user });
  } catch (error) {
    if (error instanceof EmailVerificationRequired) return Response.json({ code: "verification_required", error: error.message }, { status: 403 });
    return Response.json({ error: error instanceof Error ? error.message : "We could not sign you in." }, { status: 401 });
  }
}
