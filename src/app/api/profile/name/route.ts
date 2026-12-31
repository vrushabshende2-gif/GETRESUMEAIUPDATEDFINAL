import { consumeRateLimit } from "@/lib/ai/rate-limit";
import { currentSession } from "@/lib/auth/service";
import { verifyPassword } from "@/lib/auth/security";
import { db } from "@/lib/db";
import { correctCandidateName } from "@/lib/db/resumes";

export const runtime = "nodejs";

export async function PATCH(request: Request) {
  const user = await currentSession();
  if (!user || user.role !== "candidate") return Response.json({ error: "Candidate access is required." }, { status: 403 });
  if (!(await consumeRateLimit("profile-name:" + user.id, 5, 300_000))) return Response.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });
  try {
    const input = await request.json() as { name?: unknown; password?: unknown };
    const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
    const password = input.password;
    if (name.length < 2 || name.length > 100 || !/\p{L}/u.test(name) || typeof password !== "string" || password.length > 1024) return Response.json({ error: "Enter the corrected name and your current password." }, { status: 400 });
    const stored = await db.get<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = ?", [user.id]);
    if (!stored || !(await verifyPassword(password, stored.password_hash))) return Response.json({ error: "Your current password is incorrect." }, { status: 400 });
    if (name !== user.fullName) await correctCandidateName(user, name, stored.password_hash);
    return Response.json({ name });
  } catch {
    return Response.json({ error: "The name could not be updated. Try again." }, { status: 400 });
  }
}
