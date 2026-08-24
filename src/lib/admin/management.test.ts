import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshManagement() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-admin-management-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const management = await import("@/lib/admin/management");
  return { database, management };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("platform administration", () => {
  it("audits role changes, keeps a final admin, and controls marketplace discovery", async () => {
    const { database, management } = await freshManagement();
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("admin-one", "admin@example.com", "Admin One", "hash", "admin", timestamp, timestamp);
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("candidate-one", "candidate@example.com", "Candidate One", "hash", "candidate", timestamp, timestamp);
    const admin = { id: "admin-one", email: "admin@example.com", fullName: "Admin One", role: "admin" as const, isDiscoverable: false };

    await expect(management.updateAdminUserRole(admin, admin.id, "candidate")).rejects.toThrow("at least one platform administrator");
    await expect(management.updateAdminUserRole(admin, "candidate-one", "recruiter")).resolves.toEqual({ id: "candidate-one", role: "recruiter" });
    await expect(management.listAdminUsers(admin)).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ id: "candidate-one", role: "recruiter" })]));

    await expect(management.getPlatformSettings(admin)).resolves.toEqual({ marketplaceDiscoveryEnabled: true });
    await expect(management.updatePlatformSettings(admin, { marketplaceDiscoveryEnabled: false })).resolves.toEqual({ marketplaceDiscoveryEnabled: false });
    await expect(management.currentPlatformSettings()).resolves.toEqual({ marketplaceDiscoveryEnabled: false });
    expect(database.db.prepare("SELECT action FROM audit_logs WHERE action = 'admin.platform_settings_updated'").get()).toEqual({ action: "admin.platform_settings_updated" });
  });
});
