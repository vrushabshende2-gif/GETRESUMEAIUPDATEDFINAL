import { currentSession } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ user: await currentSession() });
}
