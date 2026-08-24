import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionUser } from "@/lib/auth/service";
import { sampleJobDescription, sampleResume } from "@/lib/resume";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshHistory() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-ats-history-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const history = await import("@/lib/ats-history");
  return { database, history };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("ATS score history", () => {
  it("deduplicates an identical score snapshot and retains changed resume history", async () => {
    const { database, history } = await freshHistory();
    const user: SessionUser = { id: "candidate-history", fullName: "Maya Kapur", email: "maya@example.com", role: "candidate", isDiscoverable: false };
    const timestamp = new Date().toISOString();
    const resume = { ...sampleResume, id: "resume-history", name: user.fullName, email: user.email };
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run(user.id, user.email, user.fullName, "hash", timestamp, timestamp);
    database.db.prepare("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)")
      .run(resume.id, user.id, "Master resume", JSON.stringify(resume), timestamp, timestamp);

    const first = await history.recordAtsScore(user, resume, sampleJobDescription);
    const same = await history.recordAtsScore(user, resume, sampleJobDescription);
    const changed = await history.recordAtsScore(user, { ...resume, summary: resume.summary + " Additional verified context." }, sampleJobDescription);

    expect(same.id).toBe(first.id);
    expect(changed.id).not.toBe(first.id);
    await expect(history.listAtsScoreHistory(user, resume.id)).resolves.toHaveLength(2);
  });
});
