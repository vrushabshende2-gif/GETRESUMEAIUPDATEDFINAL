import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeResumeDocument, sampleResume } from "@/lib/resume";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshMetrics() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-admin-metrics-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const metrics = await import("@/lib/admin/metrics");
  return { database, metrics };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("administrator candidate activity", () => {
  it("returns candidate sign-in time and resume metadata without mixing in non-candidate accounts", async () => {
    const { database, metrics } = await freshMetrics();
    const timestamp = new Date().toISOString();
    const resume = normalizeResumeDocument({ ...sampleResume, id: "admin-metrics-resume", name: "Candidate One", email: "candidate@example.com", title: "Software Engineer", experience: [] });

    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, last_login_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("candidate-metrics", "candidate@example.com", "Candidate One", "hash", "candidate", timestamp, timestamp, timestamp);
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, last_login_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("recruiter-metrics", "recruiter@example.com", "Recruiter One", "hash", "recruiter", timestamp, timestamp, timestamp);
    database.db.prepare("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)")
      .run(resume.id, "candidate-metrics", "Master resume", JSON.stringify(resume), timestamp, timestamp);
    database.db.prepare("INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, output_json, input_tokens_estimate, output_tokens_estimate, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'complete', ?, ?, ?, ?, ?)")
      .run("generation-metrics", "candidate-metrics", resume.id, "resume_draft", "test", "input-hash", "gemini-test", "{}", 120, 80, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:02.000Z");

    await expect(metrics.getAdminCandidateActivity()).resolves.toEqual([
      expect.objectContaining({
        id: "candidate-metrics",
        lastLoginAt: timestamp,
        resumes: [expect.objectContaining({ id: resume.id, title: "Software Engineer", isMaster: true })],
      }),
    ]);
    await expect(metrics.getAdminMetrics()).resolves.toMatchObject({ ai: { total: 1, complete: 1, cached: 0, failed: 0, inputTokensEstimate: 120, outputTokensEstimate: 80, averageLatencyMs: 2_000 } });
  });
});
