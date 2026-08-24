import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionUser } from "@/lib/auth/service";

type DatabaseModule = typeof import("@/lib/db");
type RecruitingModule = typeof import("@/lib/recruiting/service");

const temporaryPaths: string[] = [];

async function freshServices() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-recruiting-"));
  const databasePath = join(directory, "getresume.db");
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = databasePath;
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db") as DatabaseModule;
  const recruiting = await import("@/lib/recruiting/service") as RecruitingModule;
  return { database, recruiting, directory };
}

function insertUser(db: DatabaseModule["db"], user: SessionUser) {
  db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(user.id, user.email, user.fullName, "test-password", user.role, new Date().toISOString(), new Date().toISOString());
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
});

describe("candidate job matching and applications", () => {
  it("ranks a published role and freezes the submitted resume revision", async () => {
    const { database, recruiting } = await freshServices();
    const candidate: SessionUser = { id: "candidate-1", fullName: "Maya Kapur", email: "maya@example.com", role: "candidate", isDiscoverable: true };
    const recruiter: SessionUser = { id: "recruiter-1", fullName: "Nadia Singh", email: "nadia@example.com", role: "recruiter", isDiscoverable: false };
    insertUser(database.db, candidate);
    insertUser(database.db, recruiter);
    const job = recruiting.postRecruiterJob(recruiter, {
      title: "Senior Product Manager, Growth",
      company: "Juniper",
      location: "Bengaluru · Hybrid",
      employmentType: "Full-time",
      description: "Lead B2B SaaS activation and retention. Partner with engineering, design, and data using SQL, experimentation, user research, customer onboarding, and stakeholder management.",
    });

    const feed = recruiting.getCandidateJobFeed(candidate);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({ id: job.id, applicationStatus: null });
    expect(feed.jobs[0].score).toBeGreaterThan(0);

    const resumes = await import("@/lib/db/resumes");
    const branch = resumes.createResumeBranch(candidate, { parentResumeId: feed.masterResumeId, name: "Growth role version", targetJobId: job.id });
    resumes.saveResume(candidate, branch.resume.id, {
      ...branch.resume,
      title: "Growth Product Manager",
      summary: "Product manager with B2B SaaS growth evidence across SQL, experimentation, user research, and customer onboarding.",
      skills: ["Product management", "B2B SaaS", "SQL", "Experimentation", "User research", "Customer onboarding"],
    }, "Tailored for growth role");

    const rankedCandidate = recruiting.getRecruiterDashboard(recruiter).candidates.find((item) => item.id === candidate.id);
    expect(recruiting.getRecruiterDashboard(recruiter).candidates).toHaveLength(1);
    expect(rankedCandidate).toMatchObject({ resumeId: branch.resume.id, role: "Growth Product Manager" });
    expect(recruiting.getRecruiterCandidateProfile(recruiter, candidate.id, branch.resume.id)).toMatchObject({ id: candidate.id, name: candidate.fullName, title: "Growth Product Manager", match: { targetJobTitle: job.title } });
    expect(recruiting.getRecruiterCandidateProfile(recruiter, candidate.id, branch.resume.id)).not.toHaveProperty("email");

    const application = recruiting.submitCandidateApplication(candidate, { jobId: job.id, resumeId: feed.masterResumeId });
    const stored = database.db.prepare("SELECT resume_id, resume_revision_id, status FROM job_applications WHERE id = ?").get(application.id) as { resume_id: string; resume_revision_id: string | null; status: string };
    expect(stored).toMatchObject({ resume_id: feed.masterResumeId, status: "submitted" });
    expect(stored.resume_revision_id).toBeTruthy();
    expect(recruiting.getCandidateJobFeed(candidate).jobs[0].applicationStatus).toBe("submitted");
    expect(recruiting.getRecruiterDashboard(recruiter).applications).toEqual(expect.arrayContaining([expect.objectContaining({ id: application.id, status: "submitted", jobTitle: job.title })]));

    const currentResume = resumes.getMasterResume(candidate);
    resumes.saveResume(candidate, currentResume.id, { ...currentResume, title: "Changed after submission" }, "Changed title after applying");
    expect(recruiting.getRecruiterDashboard(recruiter).applications.find((item) => item.id === application.id)?.candidateRole)
      .toBe("Your professional title");

    expect(recruiting.updateApplicationStatus(recruiter, application.id, "interview")).toEqual({ id: application.id, status: "interview" });
    expect(recruiting.getRecruiterDashboard(recruiter).applications.find((item) => item.id === application.id)?.status).toBe("interview");

    database.db.prepare("UPDATE users SET is_discoverable = 0 WHERE id = ?").run(candidate.id);
    expect(recruiting.getRecruiterCandidateProfile(recruiter, candidate.id)).toBeNull();
  });
});
