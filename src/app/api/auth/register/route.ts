import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { registerUser } from "@/lib/auth/service";
import { deliverVerificationCode, isEmailConfigured } from "@/lib/email/resend";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  if (!(await consumeRateLimit("register:" + client, 4, 60_000))) return Response.json({ error: "Too many attempts. Please wait a minute." }, { status: 429 });
  if (process.env.NODE_ENV !== "development" && !isEmailConfigured()) {
    return Response.json({ error: "Email verification is temporarily unavailable. Please try again later." }, { status: 503 });
  }
  try {
    const input = await request.json() as { fullName?: unknown; email?: unknown; confirmEmail?: unknown; password?: unknown; role?: unknown };
    if (typeof input.fullName !== "string" || typeof input.email !== "string" || typeof input.confirmEmail !== "string" || typeof input.password !== "string") return Response.json({ error: "Enter your name, confirm your email, and choose a password." }, { status: 400 });
    if (input.role !== undefined && input.role !== "candidate" && input.role !== "recruiter") return Response.json({ error: "Choose a valid account type." }, { status: 400 });
    const result = await registerUser({ fullName: input.fullName, email: input.email, confirmEmail: input.confirmEmail, password: input.password, role: input.role });
    const delivery = await deliverVerificationCode(input.email.trim().toLowerCase(), result.code);
    return Response.json({ email: input.email.trim().toLowerCase(), delivered: delivery.delivered, developmentCode: delivery.developmentCode });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not create your account.";
    return Response.json({ error: message }, { status: message.startsWith("Email delivery") ? 502 : 400 });
  }
}
