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
  it("keeps newer saves and the stored target when a stale tab submits a draft", async () => {
    const { db } = await freshDatabase();
    const resumes = await import("@/lib/db/resumes");
    const user = { id: "owner", email: "owner@example.com", fullName: "Owner Example", role: "candidate" as const, isDiscoverable: false };
    await db.run("INSERT INTO users (id, email, full_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)", [user.id, user.email, user.fullName, "hash", user.role, new Date().toISOString()]);
    const master = await resumes.getMasterResume(user);
    const original = await resumes.getResumeEditingState(user, master.id);
    const target = { title: "Analyst", company: "Example", description: "Review project data." };
    const first = await resumes.saveResume(user, master.id, { ...master, title: "Analyst" }, undefined, { target, expectedUpdatedAt: original.updatedAt });
    await expect(resumes.saveResume(user, master.id, master, undefined, { expectedUpdatedAt: original.updatedAt })).rejects.toBeInstanceOf(resumes.ResumeSaveConflict);
    await expect(resumes.getResumeEditingState(user, master.id)).resolves.toMatchObject({ target, resume: { title: "Analyst" }, updatedAt: first.updatedAt });
    const branch = await resumes.createResumeBranch(user, { parentResumeId: master.id, target, expectedUpdatedAt: first.updatedAt });
    await expect(resumes.getResumeEditingState(user, branch.resume.id)).resolves.toMatchObject({ target });
    await expect(resumes.listResumeRevisions(user, master.id)).resolves.toHaveLength(2);
  });

  it("hides shared contact data by default and lets only the owner revoke the frozen link", async () => {
    const { db } = await freshDatabase();
    const resumes = await import("@/lib/db/resumes");
    const owner = { id: "owner", email: "owner@example.com", fullName: "Owner Example", role: "candidate" as const, isDiscoverable: false };
    const other = { ...owner, id: "other", email: "other@example.com" };
    for (const person of [owner, other]) await db.run("INSERT INTO users (id, email, full_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)", [person.id, person.email, person.fullName, "hash", person.role, new Date().toISOString()]);
    const resume = await resumes.getMasterResume(owner);
    const token = await resumes.createReviewShare(owner, resume.id);
    const explicit = await resumes.createReviewShare(owner, resume.id, { showContact: true, days: 1 });
    const shared = await resumes.getReviewByToken(token);
    expect(shared?.resume.email).toBe("");
    expect((await resumes.getReviewByToken(explicit))?.resume.email).toBe(owner.email);
    expect((await resumes.listReviewShares(owner, resume.id)).every((item) => item.expires_at)).toBe(true);
    await expect(resumes.revokeReviewShare(other, resume.id, shared!.shareId)).rejects.toThrow();
    await resumes.saveResume(owner, resume.id, { ...resume, title: "New title" });
    expect((await resumes.getReviewByToken(token))?.resume.title).toBe(resume.title);
    await resumes.revokeReviewShare(owner, resume.id, shared!.shareId);
    await expect(resumes.getReviewByToken(token)).resolves.toBeNull();
  });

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
