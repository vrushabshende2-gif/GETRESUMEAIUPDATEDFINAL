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
};

export type PlatformSettings = {
  marketplaceDiscoveryEnabled: boolean;
};

function now() { return new Date().toISOString(); }

function requireAdmin(user: SessionUser) {
  if (user.role !== "admin") throw new Error("Platform administrator access is required.");
}

export function listAdminUsers(user: SessionUser): AdminUserDirectoryEntry[] {
  requireAdmin(user);
  const rows = db.prepare([
    "SELECT users.id, users.full_name, users.email, users.role, users.created_at, users.last_login_at,",
    "COUNT(organization_memberships.organization_id) AS organization_count",
    "FROM users LEFT JOIN organization_memberships ON organization_memberships.user_id = users.id",
    "GROUP BY users.id ORDER BY users.role = 'admin' DESC, users.created_at DESC LIMIT 200",
  ].join(" ")).all() as { id: string; full_name: string; email: string; role: ManagedRole; created_at: string; last_login_at: string | null; organization_count: number }[];
  return rows.map((row) => ({ id: row.id, fullName: row.full_name, email: row.email, role: row.role, createdAt: row.created_at, lastLoginAt: row.last_login_at, organizationCount: row.organization_count }));
}

export function listAdminOrganizations(user: SessionUser): AdminOrganizationDirectoryEntry[] {
  requireAdmin(user);
  const rows = db.prepare([
    "SELECT organizations.id, organizations.name, organizations.slug, organizations.created_at,",
    "COUNT(DISTINCT organization_memberships.user_id) AS member_count, COUNT(DISTINCT jobs.id) AS job_count",
    "FROM organizations LEFT JOIN organization_memberships ON organization_memberships.organization_id = organizations.id",
    "LEFT JOIN jobs ON jobs.organization_id = organizations.id",
    "GROUP BY organizations.id ORDER BY organizations.created_at DESC LIMIT 200",
  ].join(" ")).all() as { id: string; name: string; slug: string; created_at: string; member_count: number; job_count: number }[];
  return rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug, createdAt: row.created_at, memberCount: row.member_count, jobCount: row.job_count }));
}

export function updateAdminUserRole(actor: SessionUser, userId: string, role: ManagedRole) {
  requireAdmin(actor);
  const target = db.prepare("SELECT id, role FROM users WHERE id = ? LIMIT 1").get(userId) as { id: string; role: ManagedRole } | undefined;
  if (!target) throw new Error("That account was not found.");
  if (target.role === role) return { id: target.id, role };
  if (target.role === "admin" && role !== "admin") {
    const admins = db.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'").get() as { total: number };
    if (admins.total <= 1) throw new Error("Keep at least one platform administrator.");
  }
  db.transaction(() => {
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, target.id);
    if (role === "candidate") db.prepare("DELETE FROM organization_memberships WHERE user_id = ?").run(target.id);
    recordAuditEvent({ action: "admin.user_role_updated", resourceType: "user", resourceId: target.id, userId: actor.id, metadata: { from: target.role, to: role } });
  })();
  return { id: target.id, role };
}

export function renameOrganization(actor: SessionUser, organizationId: string, name: string) {
  requireAdmin(actor);
  const normalized = name.trim().replace(/\s+/g, " ").slice(0, 120);
  if (normalized.length < 2) throw new Error("Organization names must contain at least two characters.");
  const result = db.prepare("UPDATE organizations SET name = ? WHERE id = ?").run(normalized, organizationId);
  if (!result.changes) throw new Error("That organization was not found.");
  recordAuditEvent({ action: "admin.organization_renamed", resourceType: "organization", resourceId: organizationId, userId: actor.id });
  return { id: organizationId, name: normalized };
}

export function getPlatformSettings(user: SessionUser): PlatformSettings {
  requireAdmin(user);
  return currentPlatformSettings();
}

export function currentPlatformSettings(): PlatformSettings {
  const row = db.prepare("SELECT value_json FROM platform_settings WHERE setting_key = 'marketplace_discovery_enabled' LIMIT 1").get() as { value_json: string } | undefined;
  if (!row) return { marketplaceDiscoveryEnabled: true };
  try {
    const value = JSON.parse(row.value_json) as { enabled?: unknown };
    return { marketplaceDiscoveryEnabled: value.enabled !== false };
  } catch {
    return { marketplaceDiscoveryEnabled: true };
  }
}

export function updatePlatformSettings(actor: SessionUser, input: PlatformSettings) {
  requireAdmin(actor);
  db.prepare([
    "INSERT INTO platform_settings (setting_key, value_json, updated_by, updated_at) VALUES ('marketplace_discovery_enabled', ?, ?, ?)",
    "ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  ].join(" ")).run(JSON.stringify({ enabled: input.marketplaceDiscoveryEnabled }), actor.id, now());
  recordAuditEvent({ action: "admin.platform_settings_updated", resourceType: "platform_settings", resourceId: "marketplace_discovery_enabled", userId: actor.id, metadata: { marketplaceDiscoveryEnabled: input.marketplaceDiscoveryEnabled } });
  return input;
}
