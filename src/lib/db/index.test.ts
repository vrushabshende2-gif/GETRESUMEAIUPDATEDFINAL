import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-db-invariants-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  return import("@/lib/db");
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("resume persistence invariants", () => {
  it("allows exactly one master resume for an account", async () => {
    const { db } = await freshDatabase();
    const timestamp = new Date().toISOString();
    db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'candidate', ?)")
      .run("owner-one", "owner@example.com", "Owner One", "hash", timestamp);
    const insertResume = db.prepare("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    insertResume.run("master-one", "owner-one", "Master one", "{}", 1, timestamp, timestamp);
    expect(() => insertResume.run("master-two", "owner-one", "Master two", "{}", 1, timestamp, timestamp)).toThrow();
    expect(() => insertResume.run("tailored-one", "owner-one", "Tailored", "{}", 0, timestamp, timestamp)).not.toThrow();
  });
});
