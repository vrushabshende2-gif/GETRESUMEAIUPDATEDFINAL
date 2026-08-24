import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { requestPasswordReset } from "@/lib/auth/service";
import { deliverVerificationCode, isEmailConfigured } from "@/lib/email/resend";

export const runtime = "nodejs";

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
}

export async function POST(request: Request) {
  const input = await request.json().catch(() => ({})) as { email?: unknown };
  if (typeof input.email !== "string") return Response.json({ error: "Enter your email address." }, { status: 400 });
  if (!(await consumeRateLimit("password-reset:" + clientKey(request) + ":" + input.email.trim().toLowerCase(), 4, 15 * 60_000))) {
    return Response.json({ error: "Too many reset requests. Please wait before trying again." }, { status: 429 });
  }
  const challenge = await requestPasswordReset(input.email);
  if (!challenge) return Response.json({ delivered: false, message: "If that verified account exists, a reset code has been sent." });
  if (process.env.NODE_ENV === "production" && !isEmailConfigured()) return Response.json({ error: "Password reset email delivery is not configured." }, { status: 503 });
  try {
    const result = await deliverVerificationCode(input.email.trim().toLowerCase(), challenge.code, "reset_password");
    return Response.json({ delivered: result.delivered, developmentCode: result.developmentCode, message: "If that verified account exists, a reset code has been sent." });
  } catch {
    return Response.json({ error: "We could not send a reset code. Please try again shortly." }, { status: 502 });
  }
}
