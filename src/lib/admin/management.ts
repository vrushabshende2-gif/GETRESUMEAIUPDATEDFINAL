import { recordAuditEvent } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";

export type ManagedRole = "candidate" | "recruiter" | "admin";

export type AdminUserDirectoryEntry = {
  id: string;
  fullName: string;
  email: string;
  role: ManagedRole;
  createdAt: string;
  lastLoginAt: string | null;
  organizationCount: number;
};

export type AdminOrganizationDirectoryEntry = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  memberCount: number;
  jobCount: number;
  verified: boolean;
};

export type PlatformSettings = {
  marketplaceDiscoveryEnabled: boolean;
};

function now() { return new Date().toISOString(); }

function requireAdmin(user: SessionUser) {
  if (user.role !== "admin") throw new Error("Platform administrator access is required.");
}

export async function listAdminUsers(user: SessionUser): Promise<AdminUserDirectoryEntry[]> {
  requireAdmin(user);
  const rows = await db.all<{ id: string; full_name: string; email: string; role: ManagedRole; created_at: string; last_login_at: string | null; organization_count: number }>([
    "SELECT users.id, users.full_name, users.email, users.role, users.created_at, users.last_login_at,",
    "COUNT(organization_memberships.organization_id) AS organization_count",
    "FROM users LEFT JOIN organization_memberships ON organization_memberships.user_id = users.id",
    "GROUP BY users.id ORDER BY users.role = 'admin' DESC, users.created_at DESC LIMIT 200",
  ].join(" "));
  return rows.map((row) => ({ id: row.id, fullName: row.full_name, email: row.email, role: row.role, createdAt: row.created_at, lastLoginAt: row.last_login_at, organizationCount: row.organization_count }));
}

export async function listAdminOrganizations(user: SessionUser): Promise<AdminOrganizationDirectoryEntry[]> {
  requireAdmin(user);
  const rows = await db.all<{ id: string; name: string; slug: string; created_at: string; member_count: number; job_count: number; verified: number }>([
    "SELECT organizations.id, organizations.name, organizations.slug, organizations.created_at,",
    "COUNT(DISTINCT organization_memberships.user_id) AS member_count, COUNT(DISTINCT jobs.id) AS job_count,",
    "CASE WHEN EXISTS (SELECT 1 FROM verified_organizations v WHERE v.organization_id = organizations.id) THEN 1 ELSE 0 END AS verified",
    "FROM organizations LEFT JOIN organization_memberships ON organization_memberships.organization_id = organizations.id",
    "LEFT JOIN jobs ON jobs.organization_id = organizations.id",
    "GROUP BY organizations.id ORDER BY organizations.created_at DESC LIMIT 200",
  ].join(" "));
  return rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug, createdAt: row.created_at, memberCount: row.member_count, jobCount: row.job_count, verified: Boolean(row.verified) }));
}

export async function setOrganizationVerification(actor: SessionUser, id: string, verified: boolean) {
  requireAdmin(actor);
  if (!(await db.get("SELECT id FROM organizations WHERE id = ?", [id]))) throw new Error("That organization was not found.");
  return db.transaction(async (transaction) => {
    if (verified) await transaction.run("INSERT INTO verified_organizations (organization_id, verified_at, verified_by) VALUES (?, ?, ?) ON CONFLICT (organization_id) DO NOTHING", [id, now(), actor.id]);
    else await transaction.run("DELETE FROM verified_organizations WHERE organization_id = ?", [id]);
    await recordAuditEvent({ action: verified ? "organization.verified" : "organization.verification_removed", resourceType: "organization", resourceId: id, userId: actor.id }, transaction);
    return { id, verified };
  });
}

export async function updateAdminUserRole(actor: SessionUser, userId: string, role: ManagedRole) {
  requireAdmin(actor);
  const target = await db.get<{ id: string; role: ManagedRole }>("SELECT id, role FROM users WHERE id = ? LIMIT 1", [userId]);
  if (!target) throw new Error("That account was not found.");
  if (target.role === role) return { id: target.id, role };
  if (target.role === "admin" && role !== "admin") {
    const admins = await db.get<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'");
    if ((admins?.total || 0) <= 1) throw new Error("Keep at least one platform administrator.");
  }
  await db.transaction(async (transaction) => {
    await transaction.run("UPDATE users SET role = ? WHERE id = ?", [role, target.id]);
    if (role === "candidate") await transaction.run("DELETE FROM organization_memberships WHERE user_id = ?", [target.id]);
    await recordAuditEvent({ action: "admin.user_role_updated", resourceType: "user", resourceId: target.id, userId: actor.id, metadata: { from: target.role, to: role } }, transaction);
  });
  return { id: target.id, role };
}

export async function renameOrganization(actor: SessionUser, organizationId: string, name: string) {
  requireAdmin(actor);
  const normalized = name.trim().replace(/\s+/g, " ").slice(0, 120);
  if (normalized.length < 2) throw new Error("Organization names must contain at least two characters.");
  const result = await db.run("UPDATE organizations SET name = ? WHERE id = ?", [normalized, organizationId]);
  if (!result.changes) throw new Error("That organization was not found.");
  await recordAuditEvent({ action: "admin.organization_renamed", resourceType: "organization", resourceId: organizationId, userId: actor.id });
  return { id: organizationId, name: normalized };
}

export async function getPlatformSettings(user: SessionUser): Promise<PlatformSettings> {
  requireAdmin(user);
  return currentPlatformSettings();
}

export async function currentPlatformSettings(): Promise<PlatformSettings> {
  const row = await db.get<{ value_json: string }>("SELECT value_json FROM platform_settings WHERE setting_key = 'marketplace_discovery_enabled' LIMIT 1");
  if (!row) return { marketplaceDiscoveryEnabled: true };
  try {
    const value = JSON.parse(row.value_json) as { enabled?: unknown };
    return { marketplaceDiscoveryEnabled: value.enabled !== false };
  } catch {
    return { marketplaceDiscoveryEnabled: true };
  }
}

export async function updatePlatformSettings(actor: SessionUser, input: PlatformSettings) {
  requireAdmin(actor);
  await db.run([
    "INSERT INTO platform_settings (setting_key, value_json, updated_by, updated_at) VALUES ('marketplace_discovery_enabled', ?, ?, ?)",
    "ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  ].join(" "), [JSON.stringify({ enabled: input.marketplaceDiscoveryEnabled }), actor.id, now()]);
  await recordAuditEvent({ action: "admin.platform_settings_updated", resourceType: "platform_settings", resourceId: "marketplace_discovery_enabled", userId: actor.id, metadata: { marketplaceDiscoveryEnabled: input.marketplaceDiscoveryEnabled } });
  return input;
}
