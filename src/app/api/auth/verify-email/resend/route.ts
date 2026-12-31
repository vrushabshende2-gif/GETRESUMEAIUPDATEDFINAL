import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { requestVerificationCode } from "@/lib/auth/service";
import { deliverVerificationCode, isEmailConfigured } from "@/lib/email/resend";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  if (!(await consumeRateLimit("verify-resend:ip:" + client, 5, 60_000))) return Response.json({ error: "Wait a minute before requesting another code." }, { status: 429 });
  if (process.env.NODE_ENV !== "development" && !isEmailConfigured()) return Response.json({ error: "Email verification is temporarily unavailable." }, { status: 503 });
  try {
    const input = await request.json() as { email?: unknown; password?: unknown };
    if (typeof input.email !== "string" || input.email.length > 254 || typeof input.password !== "string" || input.password.length > 1024) return Response.json({ error: "Enter your account email and password." }, { status: 400 });
    const email = input.email.trim().toLowerCase();
    if (!(await consumeRateLimit("verify-resend:account:" + email, 1, 60_000))) return Response.json({ error: "Wait a minute before requesting another code." }, { status: 429 });
    const result = await requestVerificationCode(email, input.password);
    if (!result) return Response.json({ error: "Sign in with the password you used at registration to continue verification." }, { status: 400 });
    return Response.json(await deliverVerificationCode(email, result.code));
  } catch {
    return Response.json({ error: "We couldn't send a new code. Try again in a minute." }, { status: 502 });
  }
}
