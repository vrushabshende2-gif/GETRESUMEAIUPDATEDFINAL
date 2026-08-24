import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";

type AuditEvent = {
  action: string;
  resourceType: string;
  resourceId: string;
  userId?: string | null;
  organizationId?: string | null;
  metadata?: Record<string, unknown>;
};

/** Records security-relevant state changes without storing private resume content. */
export function recordAuditEvent(event: AuditEvent) {
  db.prepare([
    "INSERT INTO audit_logs (id, user_id, organization_id, action, resource_type, resource_id, metadata_json, created_at)",
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ].join(" ")).run(
    randomToken(16),
    event.userId || null,
    event.organizationId || null,
    event.action,
    event.resourceType,
    event.resourceId,
    JSON.stringify(event.metadata || {}),
    new Date().toISOString(),
  );
}
