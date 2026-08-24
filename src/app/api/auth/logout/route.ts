import { destroySession } from "@/lib/auth/service";

export const runtime = "nodejs";

export async function POST() {
  await destroySession();
  return Response.json({ ok: true });
}
