import { currentSession } from "@/lib/auth/service";
import { renameOrganization, setOrganizationVerification } from "@/lib/admin/management";

export const runtime = "nodejs";

export async function PATCH(request: Request, context: { params: Promise<{ organizationId: string }> }) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to manage organizations." }, { status: 401 });
  try {
    const input = await request.json() as { name?: unknown; verified?: unknown };
    const { organizationId } = await context.params;
    if (typeof input.verified === "boolean") return Response.json({ organization: await setOrganizationVerification(user, organizationId, input.verified) });
    if (typeof input.name !== "string") return Response.json({ error: "Provide an organization name." }, { status: 400 });
    return Response.json({ organization: await renameOrganization(user, organizationId, input.name) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not update that organization.";
    return Response.json({ error: message }, { status: message.includes("administrator") ? 403 : 400 });
  }
}
