import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { verifyEmailOtp } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  if (!(await consumeRateLimit("verify:" + client, 8, 60_000))) return Response.json({ error: "Too many verification attempts. Please wait a minute." }, { status: 429 });
  try {
    const input = await request.json() as { email?: unknown; code?: unknown };
    if (typeof input.email !== "string" || typeof input.code !== "string" || !/^\d{6}$/.test(input.code.trim())) return Response.json({ error: "Enter your email and six-digit verification code." }, { status: 400 });
    const user = await verifyEmailOtp(input.email, input.code);
    return Response.json({ user });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not verify this code." }, { status: 400 });
  }
}
