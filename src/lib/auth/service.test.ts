import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshAuth() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-auth-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const security = await import("@/lib/auth/security");
  const service = await import("@/lib/auth/service");
  return { database, security, service };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("password reset", () => {
  it("changes the password, consumes the code, and invalidates every session", async () => {
    const { database, security, service } = await freshAuth();
    const previousHash = await security.hashPassword("an old password that is long enough");
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run("candidate-1", "candidate@example.com", "Candidate One", previousHash, timestamp, timestamp);
    database.db.prepare("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .run("session-1", "candidate-1", "token-hash", new Date(Date.now() + 60_000).toISOString(), timestamp);

    const challenge = await service.requestPasswordReset("candidate@example.com");
    expect(challenge?.code).toMatch(/^\d{6}$/);
    await service.resetPassword("candidate@example.com", challenge!.code, "a new password that is long enough");

    const user = database.db.prepare("SELECT password_hash FROM users WHERE id = 'candidate-1'").get() as { password_hash: string };
    expect(await security.verifyPassword("a new password that is long enough", user.password_hash)).toBe(true);
    expect(database.db.prepare("SELECT id FROM sessions WHERE user_id = 'candidate-1'").get()).toBeUndefined();
    expect(database.db.prepare("SELECT id FROM otp_challenges WHERE email = 'candidate@example.com' AND purpose = 'reset_password'").get()).toBeUndefined();
    expect(database.db.prepare("SELECT action FROM audit_logs WHERE action = 'account.password_reset'").get()).toEqual({ action: "account.password_reset" });
  }, 12_000);

  it("does not create reset challenges for an unverified or unknown email", async () => {
    const { database, security, service } = await freshAuth();
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'candidate', ?)")
      .run("candidate-2", "unverified@example.com", "Candidate Two", await security.hashPassword("a long password for an unverified user"), timestamp);
    await expect(service.requestPasswordReset("unverified@example.com")).resolves.toBeNull();
    await expect(service.requestPasswordReset("unknown@example.com")).resolves.toBeNull();
  });
});

describe("verified contact profile", () => {
  it("locks identity and synchronizes one contact card across new resume branches", async () => {
    const { database } = await freshAuth();
    const resumes = await import("@/lib/db/resumes");
    const security = await import("@/lib/auth/security");
    const timestamp = new Date().toISOString();
    await database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run("candidate-contact", "person@example.com", "Person Example", await security.hashPassword("a long test password for the profile"), timestamp, timestamp);
    const user = { id: "candidate-contact", email: "person@example.com", fullName: "Person Example", role: "candidate" as const, isDiscoverable: true };
    const initial = await resumes.getResumeWorkspace(user);
    const saved = await resumes.saveProfileContact(user, { phoneCountryCode: "+91", phoneNationalNumber: "9876543210", address: "Bengaluru, Karnataka, India", linkedin: "https://linkedin.com/in/person-example", github: "https://github.com/person-example", website: "https://person.example" });
    expect(saved.synchronizedResumes).toBe(1);
    const master = await resumes.getMasterResume(user);
    expect(master).toMatchObject({ name: "Person Example", email: "person@example.com", phone: "+91 9876543210", location: "Bengaluru, Karnataka, India", github: "https://github.com/person-example" });
    const branch = await resumes.createResumeBranch(user, { parentResumeId: initial.activeResume.id, name: "Tailored role" });
    expect(branch.resume).toMatchObject({ name: "Person Example", email: "person@example.com", phone: "+91 9876543210" });
  });

  it("syncs reusable career facts from a tailored branch without replacing master positioning", async () => {
    const { database } = await freshAuth();
    const resumes = await import("@/lib/db/resumes");
    const security = await import("@/lib/auth/security");
    const timestamp = new Date().toISOString();
    await database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run("candidate-sync", "sync@example.com", "Sync Candidate", await security.hashPassword("a long test password for branch sync"), timestamp, timestamp);
    const user = { id: "candidate-sync", email: "sync@example.com", fullName: "Sync Candidate", role: "candidate" as const, isDiscoverable: true };
    const master = await resumes.getMasterResume(user);
    const branch = await resumes.createResumeBranch(user, { parentResumeId: master.id, name: "Target role version" });
    await resumes.saveResume(user, branch.resume.id, {
      ...branch.resume,
      title: "Targeted Product Leader",
      summary: "Target-specific positioning that should stay on the tailored branch.",
      skills: ["SQL", "Product strategy"],
      experience: [{ id: "synced-experience", company: "Acme", role: "Product Manager", dates: "2023 — Present", location: "Remote", bullets: [{ id: "synced-bullet", text: "Led a product initiative with verified impact.", evidenceIds: [] }] }],
      projects: [],
      education: [{ school: "Example University", degree: "B.Tech", dates: "2018 — 2022" }],
      certifications: [],
    }, "Completed tailored career facts");

    await expect(resumes.syncResumeCoreFactsToMaster(user, branch.resume.id)).resolves.toMatchObject({ masterResumeId: master.id, sourceResumeId: branch.resume.id });
    await expect(resumes.getMasterResume(user)).resolves.toMatchObject({
      title: "Your professional title",
      summary: "",
      skills: ["SQL", "Product strategy"],
      experience: [expect.objectContaining({ company: "Acme" })],
      education: [{ school: "Example University", degree: "B.Tech", dates: "2018 — 2022" }],
    });
    await expect(resumes.listCareerProfileSnapshots(user)).resolves.toEqual([expect.objectContaining({
      source: "resume",
      strengths: ["SQL", "Product strategy"],
      roles: expect.arrayContaining(["Product Manager"]),
    })]);
  });
});
