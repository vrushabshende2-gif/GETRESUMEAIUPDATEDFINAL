import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;
const previousGeminiApiKey = process.env.GEMINI_API_KEY;
const originalFetch = globalThis.fetch;

async function freshJobs() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-ai-jobs-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const jobs = await import("@/lib/ai/jobs");
  const queued = await import("@/lib/ai/queued-tasks");
  const worker = await import("@/lib/tasks/worker");
  const resumes = await import("@/lib/db/resumes");
  return { database, jobs, queued, worker, resumes };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
  if (previousGeminiApiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = previousGeminiApiKey;
  globalThis.fetch = originalFetch;
});

describe("durable resume generation jobs", () => {
  it("deduplicates matching pending jobs and stores a redacted snapshot", async () => {
    const { database, jobs, resumes } = await freshJobs();
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run("candidate-ai", "candidate@example.com", "Candidate Example", "hash", timestamp, timestamp);
    const user = { id: "candidate-ai", email: "candidate@example.com", fullName: "Candidate Example", role: "candidate" as const, isDiscoverable: true };
    const master = await resumes.getMasterResume(user);
    const jobDescription = Array.from({ length: 20 }, (_, index) => "Requirement line " + String(index + 1) + " with enough context for validation.").join("\n");

    const first = await jobs.enqueueResumeDraftGeneration({ userId: user.id, resume: { ...master, phone: "+91 9876543210", location: "Pune, India" }, jobDescription });
    const second = await jobs.enqueueResumeDraftGeneration({ userId: user.id, resume: { ...master, phone: "+91 9876543210", location: "Pune, India" }, jobDescription });

    expect(first).toMatchObject({ status: "pending" });
    expect(second).toEqual(first);
    const task = database.db.prepare("SELECT payload_json, status FROM background_tasks WHERE dedupe_key = ?").get("ai-generation:" + first.id) as { payload_json: string; status: string };
    expect(task.status).toBe("pending");
    expect(task.payload_json).not.toContain("9876543210");
    expect(task.payload_json).not.toContain("Pune, India");
  });

  it("regenerates instead of exposing an unvalidated legacy cache entry", async () => {
    const { database, jobs, resumes } = await freshJobs();
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run("candidate-cache", "cache@example.com", "Cache Candidate", "hash", timestamp, timestamp);
    const user = { id: "candidate-cache", email: "cache@example.com", fullName: "Cache Candidate", role: "candidate" as const, isDiscoverable: true };
    const master = await resumes.getMasterResume(user);
    const jobDescription = Array.from({ length: 20 }, (_, index) => "Requirement line " + String(index + 1) + " with enough context for validation.").join("\n");
    const first = await jobs.enqueueResumeDraftGeneration({ userId: user.id, resume: master, jobDescription });
    database.db.prepare("UPDATE ai_generations SET status = 'complete', output_json = ?, completed_at = ? WHERE id = ?")
      .run(JSON.stringify({ summary: "not a valid draft", bullets: [] }), timestamp, first.id);

    const retry = await jobs.enqueueResumeDraftGeneration({ userId: user.id, resume: master, jobDescription });

    expect(retry).toMatchObject({ status: "pending" });
    expect(retry.id).not.toBe(first.id);
  });

  it("queues interview preparation and job-description review without contact data", async () => {
    const { database, queued, resumes } = await freshJobs();
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'candidate', ?, ?)")
      .run("candidate-queued", "queued@example.com", "Queued Candidate", "hash", timestamp, timestamp);
    const user = { id: "candidate-queued", email: "queued@example.com", fullName: "Queued Candidate", role: "candidate" as const, isDiscoverable: true };
    const master = await resumes.getMasterResume(user);
    const jobDescription = Array.from({ length: 20 }, (_, index) => "Requirement line " + String(index + 1) + " with enough context for validation.").join("\n");

    const interview = await queued.enqueueInterviewPrepGeneration({ userId: user.id, resume: { ...master, phone: "+91 9999999999" }, jobDescription });
    const assistant = await queued.enqueueResumeAssistantGeneration({ userId: user.id, resume: master, jobDescription, userMessage: "Make the profile more specific using only confirmed evidence." });
    const feedback = await queued.enqueueJobFeedbackGeneration({ userId: user.id, jobDescription });

    expect(interview).toMatchObject({ task: "interview_prep", status: "pending" });
    expect(assistant).toMatchObject({ task: "resume_assistant", status: "pending" });
    expect(feedback).toMatchObject({ task: "job_feedback", status: "pending" });
    const interviewTask = database.db.prepare("SELECT payload_json FROM background_tasks WHERE dedupe_key = ?").get("ai-generation:" + interview.id) as { payload_json: string };
    expect(interviewTask.payload_json).not.toContain("9999999999");
  });

  it("runs a queued Gemini task to a validated terminal result", async () => {
    const { database, queued, worker } = await freshJobs();
    const timestamp = new Date().toISOString();
    database.db.prepare("INSERT INTO users (id, email, full_name, password_hash, role, email_verified_at, created_at) VALUES (?, ?, ?, ?, 'recruiter', ?, ?)")
      .run("recruiter-queued", "recruiter@example.com", "Recruiter Queued", "hash", timestamp, timestamp);
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        summary: "The role is clear about outcomes and would benefit from prioritizing the essentials for the first ninety days.",
        strengths: ["The description explains the intended customer and operational outcome."],
        improvements: ["Separate essential experience from requirements that can reasonably be learned after joining."],
        requirementsToClarify: ["Clarify the expected decision scope for the first six months."],
      }) }] } }],
    }), { status: 200 })) as typeof fetch;
    const jobDescription = Array.from({ length: 20 }, (_, index) => "Requirement line " + String(index + 1) + " with enough context for validation.").join("\n");

    const generation = await queued.enqueueJobFeedbackGeneration({ userId: "recruiter-queued", jobDescription });

    await expect(worker.runPendingTasks()).resolves.toEqual({ completed: 1, failed: 0 });
    await expect(queued.getQueuedAiGeneration("recruiter-queued", generation.id, "job_feedback")).resolves.toMatchObject({
      status: "complete",
      value: expect.objectContaining({ strengths: [expect.stringContaining("customer")] }),
    });
    expect(database.db.prepare("SELECT status FROM background_tasks WHERE dedupe_key = ?").get("ai-generation:" + generation.id)).toEqual({ status: "complete" });
  });
});
