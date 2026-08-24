import { currentSession } from "@/lib/auth/service";
import { updateAdminUserRole, type ManagedRole } from "@/lib/admin/management";

export const runtime = "nodejs";

export async function PATCH(request: Request, context: { params: Promise<{ userId: string }> }) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to manage users." }, { status: 401 });
  try {
    const input = await request.json() as { role?: unknown };
    if (input.role !== "candidate" && input.role !== "recruiter" && input.role !== "admin") return Response.json({ error: "Choose a valid account role." }, { status: 400 });
    const { userId } = await context.params;
    return Response.json({ user: await updateAdminUserRole(user, userId, input.role as ManagedRole) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not update that account.";
    return Response.json({ error: message }, { status: message.includes("administrator") ? 403 : 400 });
  }
}
