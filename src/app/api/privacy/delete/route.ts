import { destroySession, currentSession } from "@/lib/auth/service";
import { recordAuditEvent } from "@/lib/audit";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to delete your account." }, { status: 401 });
  const input = await request.json() as { confirmation?: unknown };
  if (input.confirmation !== "DELETE MY ACCOUNT") return Response.json({ error: "Explicit deletion confirmation is required." }, { status: 400 });
  db.transaction(() => {
    recordAuditEvent({ action: "account.deleted", resourceType: "user", resourceId: user.id, userId: user.id });
    db.prepare("DELETE FROM users WHERE id = ?").run(user.id);
  })();
  await destroySession();
  return Response.json({ ok: true });
}
