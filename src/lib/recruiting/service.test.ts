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
    const job = await recruiting.postRecruiterJob(recruiter, {
      title: "Senior Product Manager, Growth",
      company: "Juniper",
      location: "Bengaluru · Hybrid",
      employmentType: "Full-time",
      description: "Lead B2B SaaS activation and retention. Partner with engineering, design, and data using SQL, experimentation, user research, customer onboarding, and stakeholder management.",
    });

    const feed = await recruiting.getCandidateJobFeed(candidate);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({ id: job.id, applicationStatus: null });
    expect(feed.jobs[0].score).toBeGreaterThan(0);

    const resumes = await import("@/lib/db/resumes");
    const branch = await resumes.createResumeBranch(candidate, { parentResumeId: feed.masterResumeId, name: "Growth role version", targetJobId: job.id });
    await resumes.saveResume(candidate, branch.resume.id, {
      ...branch.resume,
      title: "Growth Product Manager",
      summary: "Product manager with B2B SaaS growth evidence across SQL, experimentation, user research, and customer onboarding.",
      skills: ["Product management", "B2B SaaS", "SQL", "Experimentation", "User research", "Customer onboarding"],
    }, "Tailored for growth role");

    const recruiterDashboard = await recruiting.getRecruiterDashboard(recruiter);
    expect(recruiterDashboard.candidates).toHaveLength(0);
    const { updateDiscoverability } = await import("@/lib/auth/service");
    await updateDiscoverability(candidate, true);
    expect((await recruiting.getRecruiterDashboard(recruiter)).candidates).toHaveLength(0);
    const org = await database.db.get<{ id: string }>("SELECT organization_id AS id FROM organization_memberships WHERE user_id = ?", [recruiter.id]);
    const { setOrganizationVerification } = await import("@/lib/admin/management");
    const admin: SessionUser = { ...recruiter, id: "admin-1", email: "admin@example.com", role: "admin" };
    insertUser(database.db, admin);
    await expect(setOrganizationVerification(recruiter, org!.id, true)).rejects.toThrow();
    await setOrganizationVerification(admin, org!.id, true);
    const discoverableDashboard = await recruiting.getRecruiterDashboard(recruiter);
    const rankedCandidate = discoverableDashboard.candidates.find((item) => item.id === candidate.id);
    expect(discoverableDashboard.candidates).toHaveLength(1);
    expect(rankedCandidate).toMatchObject({ resumeId: branch.resume.id, role: "Growth Product Manager" });
    await expect(recruiting.getRecruiterCandidateProfile(recruiter, candidate.id, branch.resume.id)).resolves.toMatchObject({ id: candidate.id, name: candidate.fullName, title: "Growth Product Manager", match: { targetJobTitle: job.title } });
    await expect(recruiting.getRecruiterCandidateProfile(recruiter, candidate.id, branch.resume.id)).resolves.not.toHaveProperty("email");

    const application = await recruiting.submitCandidateApplication(candidate, { jobId: job.id, resumeId: feed.masterResumeId });
    const stored = database.db.prepare("SELECT resume_id, resume_revision_id, status FROM job_applications WHERE id = ?").get(application.id) as { resume_id: string; resume_revision_id: string | null; status: string };
    expect(stored).toMatchObject({ resume_id: feed.masterResumeId, status: "submitted" });
    expect(stored.resume_revision_id).toBeTruthy();
    expect(await recruiting.listCandidateApplications(candidate)).toEqual([expect.objectContaining({ id: application.id, jobTitle: job.title, status: "submitted" })]);
    await expect(recruiting.manageRecruiterJob(candidate, job.id, { status: "closed" })).rejects.toThrow();
    await recruiting.manageRecruiterJob(recruiter, job.id, { status: "closed" });
    await expect(recruiting.getPublishedJob(job.id)).resolves.toBeNull();
    await expect(recruiting.listCandidateApplications(candidate)).resolves.toHaveLength(1);
    await recruiting.manageRecruiterJob(recruiter, job.id, { status: "published" });
    expect((await recruiting.getCandidateJobFeed(candidate)).jobs[0].applicationStatus).toBe("submitted");
    expect((await recruiting.getRecruiterDashboard(recruiter)).applications).toEqual(expect.arrayContaining([expect.objectContaining({ id: application.id, status: "submitted", jobTitle: job.title })]));

    const currentResume = await resumes.getMasterResume(candidate);
    await resumes.saveResume(candidate, currentResume.id, { ...currentResume, title: "Changed after submission" }, "Changed title after applying");
    expect((await recruiting.getRecruiterDashboard(recruiter)).applications.find((item) => item.id === application.id)?.candidateRole)
      .toBe("Your professional title");

    await expect(recruiting.updateApplicationStatus(recruiter, application.id, "interview")).resolves.toEqual({ id: application.id, status: "interview" });
    expect((await recruiting.getRecruiterDashboard(recruiter)).applications.find((item) => item.id === application.id)?.status).toBe("interview");

    database.db.prepare("UPDATE users SET is_discoverable = 0 WHERE id = ?").run(candidate.id);
    await expect(recruiting.getRecruiterCandidateProfile(recruiter, candidate.id)).resolves.toBeNull();
  });
});
