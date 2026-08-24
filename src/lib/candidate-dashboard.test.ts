import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionUser } from "@/lib/auth/service";
import { normalizeResumeDocument, sampleResume } from "@/lib/resume";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshDashboard() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-dashboard-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const dashboard = await import("@/lib/candidate-dashboard");
  return { database, dashboard };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("candidate dashboard", () => {
  it("shows only the candidate's resume score and published in-platform market signals", async () => {
    const { database, dashboard } = await freshDashboard();
    const timestamp = new Date().toISOString();
    const user: SessionUser = { id: "dashboard-candidate", fullName: "Dashboard Candidate", email: "dashboard@example.com", role: "candidate", isDiscoverable: false };
    const resume = normalizeResumeDocument({ ...sampleResume, id: "dashboard-resume", name: user.fullName, email: user.email, title: "Data Analyst", skills: ["SQL"], summary: "Evidence-led analytics professional.", experience: [] });

    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, last_login_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?, ?)")
      .run(user.id, user.email, user.fullName, "hash", timestamp, timestamp, timestamp);
    database.db.prepare("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)")
      .run(resume.id, user.id, "Master resume", JSON.stringify(resume), timestamp, timestamp);
    database.db.prepare("INSERT INTO ats_score_history (id, user_id, resume_id, input_hash, job_label, overall_score, report_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("score-dashboard", user.id, resume.id, "unique-input", "Data Analyst", 84, "{}", timestamp);
    database.db.prepare("INSERT INTO jobs (id, title, company, location, employment_type, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'published', ?)")
      .run("job-dashboard", "Data Analyst", "GetResume", "Remote", "full-time", "Use SQL and Python to deliver data analysis for product teams.", timestamp);

    const data = await dashboard.getCandidateDashboard(user);

    expect(data.resumes).toEqual([expect.objectContaining({ id: resume.id, latestAtsScore: 84, title: "Data Analyst" })]);
    expect(data.market.jobCount).toBe(1);
    expect(data.market.skills.map((skill) => skill.label)).toEqual(expect.arrayContaining(["SQL", "Python", "Data analysis"]));
  });
});
