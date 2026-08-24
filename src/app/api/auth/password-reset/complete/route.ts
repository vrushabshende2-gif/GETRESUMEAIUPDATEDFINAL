import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { resetPassword } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const input = await request.json().catch(() => ({})) as { email?: unknown; code?: unknown; password?: unknown };
  if (typeof input.email !== "string" || typeof input.code !== "string" || typeof input.password !== "string") {
    return Response.json({ error: "Enter your email, reset code, and a new password." }, { status: 400 });
  }
  if (!(await consumeRateLimit("password-reset-complete:" + input.email.trim().toLowerCase(), 6, 15 * 60_000))) {
    return Response.json({ error: "Too many attempts. Request a new reset code and try again later." }, { status: 429 });
  }
  try {
    await resetPassword(input.email, input.code, input.password);
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not reset your password." }, { status: 400 });
  }
}
