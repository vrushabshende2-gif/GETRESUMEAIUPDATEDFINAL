import { createHash } from "node:crypto";

import { recordAuditEvent } from "@/lib/audit";
import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";
import { sanitizeDraft, type GeneratedResumeDraft } from "@/lib/ai/contracts";
import { configuredGeminiModel, generateWithGemini, resumeDraftPromptVersion } from "@/lib/ai/gemini";
import { enqueueTask } from "@/lib/tasks/queue";
import type { ResumeDocument } from "@/lib/resume";

const cacheLifetimeMs = 24 * 60 * 60 * 1_000;

type GenerationRow = {
  id: string;
  status: "pending" | "complete" | "failed" | "cached";
  output_json: string | null;
  created_at: string;
};

export type ResumeGenerationStatus = {
  id: string;
  status: "pending" | "complete" | "failed";
  resume?: GeneratedResumeDraft;
};

export type ResumeDraftTaskPayload = {
  generationId: string;
  userId: string;
  resume: ResumeDocument;
  jobDescription: string;
};

function now() { return new Date().toISOString(); }

function tokenEstimate(value: string) {
  return Math.ceil(value.length / 4);
}

function hashInput(resume: ResumeDocument, jobDescription: string) {
  return createHash("sha256").update(JSON.stringify({
    title: resume.title,
    summary: resume.summary,
    skills: resume.skills,
    experience: resume.experience,
    education: resume.education,
    jobDescription,
  })).digest("hex");
}

function redactedResumeSnapshot(resume: ResumeDocument): ResumeDocument {
  return {
    ...resume,
    name: "",
    email: "",
    phone: "",
    location: "",
    website: "",
    linkedin: "",
    github: "",
  };
}

function toStatus(row: GenerationRow): ResumeGenerationStatus {
  if (row.status === "complete" || row.status === "cached") {
    if (!row.output_json) return { id: row.id, status: "failed" };
    try {
      return { id: row.id, status: "complete", resume: JSON.parse(row.output_json) as GeneratedResumeDraft };
    } catch {
      return { id: row.id, status: "failed" };
    }
  }
  return { id: row.id, status: row.status };
}

export async function enqueueResumeDraftGeneration(input: { userId: string; resume: ResumeDocument; jobDescription: string }): Promise<ResumeGenerationStatus> {
  const inputHash = hashInput(input.resume, input.jobDescription);
  const cacheCutoff = new Date(Date.now() - cacheLifetimeMs).toISOString();
  const cached = await db.get<GenerationRow>([
    "SELECT id, status, output_json, created_at FROM ai_generations",
    "WHERE user_id = ? AND task = 'resume_draft' AND prompt_version = ? AND input_hash = ?",
    "AND status IN ('complete', 'cached') AND created_at >= ? AND output_json IS NOT NULL",
    "ORDER BY created_at DESC LIMIT 1",
  ].join(" "), [input.userId, resumeDraftPromptVersion, inputHash, cacheCutoff]);

  const generationId = randomToken(16);
  if (cached?.output_json) {
    try {
      const draft = sanitizeDraft(JSON.parse(cached.output_json), input.resume);
      const outputJson = JSON.stringify(draft);
      await db.run([
        "INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, cached_from_id, output_json, input_tokens_estimate, output_tokens_estimate, created_at, completed_at)",
        "VALUES (?, ?, ?, 'resume_draft', ?, ?, ?, 'cached', ?, ?, 0, ?, ?, ?)",
      ].join(" "), [generationId, input.userId, input.resume.id, resumeDraftPromptVersion, inputHash, configuredGeminiModel(), cached.id, outputJson, tokenEstimate(outputJson), now(), now()]);
      return { id: generationId, status: "complete", resume: draft };
    } catch {
      // Cache entries created by older synchronous routes are treated as untrusted and regenerated.
    }
  }

  const existing = await db.get<GenerationRow>([
    "SELECT id, status, output_json, created_at FROM ai_generations",
    "WHERE user_id = ? AND task = 'resume_draft' AND prompt_version = ? AND input_hash = ? AND status = 'pending'",
    "ORDER BY created_at DESC LIMIT 1",
  ].join(" "), [input.userId, resumeDraftPromptVersion, inputHash]);
  if (existing) return toStatus(existing);

  const snapshot = redactedResumeSnapshot(input.resume);
  const timestamp = now();
  await db.transaction(async (transaction) => {
    await transaction.run([
      "INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, input_tokens_estimate, created_at)",
      "VALUES (?, ?, ?, 'resume_draft', ?, ?, ?, 'pending', ?, ?)",
    ].join(" "), [generationId, input.userId, input.resume.id, resumeDraftPromptVersion, inputHash, configuredGeminiModel(), tokenEstimate(JSON.stringify({ resume: snapshot, jobDescription: input.jobDescription })), timestamp]);
    await enqueueTask({
      kind: "ai_generation",
      payload: { generationId, userId: input.userId, resume: snapshot, jobDescription: input.jobDescription } satisfies ResumeDraftTaskPayload,
      dedupeKey: "ai-generation:" + generationId,
    }, transaction);
    await recordAuditEvent({ action: "ai.resume_draft.queued", resourceType: "ai_generation", resourceId: generationId, userId: input.userId, metadata: { promptVersion: resumeDraftPromptVersion, model: configuredGeminiModel() } }, transaction);
  });
  return { id: generationId, status: "pending" };
}

function asResumeDraftTaskPayload(payload: Record<string, unknown>): ResumeDraftTaskPayload | null {
  if (typeof payload.generationId !== "string" || typeof payload.userId !== "string" || typeof payload.jobDescription !== "string" || !payload.resume || typeof payload.resume !== "object") return null;
  return { generationId: payload.generationId, userId: payload.userId, jobDescription: payload.jobDescription, resume: payload.resume as ResumeDocument };
}

export async function runResumeDraftGenerationTask(payload: Record<string, unknown>) {
  const task = asResumeDraftTaskPayload(payload);
  if (!task) throw new Error("AI generation task has an invalid payload.");
  const generation = await db.get<{ status: GenerationRow["status"] }>("SELECT status FROM ai_generations WHERE id = ? AND user_id = ? AND task = 'resume_draft' LIMIT 1", [task.generationId, task.userId]);
  if (!generation) throw new Error("AI generation no longer exists.");
  if (generation.status === "complete" || generation.status === "cached") return;

  const generated = await generateWithGemini(task.resume, task.jobDescription);
  const draft = sanitizeDraft(generated, task.resume);
  const outputJson = JSON.stringify(draft);
  await db.run([
    "UPDATE ai_generations SET status = 'complete', output_json = ?, output_tokens_estimate = ?, completed_at = ?",
    "WHERE id = ? AND user_id = ?",
  ].join(" "), [outputJson, tokenEstimate(outputJson), now(), task.generationId, task.userId]);
  await recordAuditEvent({ action: "ai.resume_draft.completed", resourceType: "ai_generation", resourceId: task.generationId, userId: task.userId, metadata: { promptVersion: resumeDraftPromptVersion, model: configuredGeminiModel() } });
}

export async function recordResumeDraftGenerationFailure(payload: Record<string, unknown>, attempts: number) {
  const task = asResumeDraftTaskPayload(payload);
  if (!task || attempts < 5) return;
  await db.run("UPDATE ai_generations SET status = 'failed', completed_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'", [now(), task.generationId, task.userId]);
  await recordAuditEvent({ action: "ai.resume_draft.failed", resourceType: "ai_generation", resourceId: task.generationId, userId: task.userId, metadata: { promptVersion: resumeDraftPromptVersion, attempts } });
}

export async function getResumeDraftGenerationStatus(userId: string, generationId: string): Promise<ResumeGenerationStatus | null> {
  const row = await db.get<GenerationRow>([
    "SELECT id, status, output_json, created_at FROM ai_generations",
    "WHERE id = ? AND user_id = ? AND task = 'resume_draft' LIMIT 1",
  ].join(" "), [generationId, userId]);
  if (!row) return null;
  if (row.status === "pending") {
    const background = await db.get<{ status: "pending" | "running" | "complete" | "failed" }>("SELECT status FROM background_tasks WHERE dedupe_key = ? LIMIT 1", ["ai-generation:" + generationId]);
    if (background?.status === "failed") {
      await db.run("UPDATE ai_generations SET status = 'failed', completed_at = ? WHERE id = ? AND status = 'pending'", [now(), generationId]);
      return { id: generationId, status: "failed" };
    }
  }
  return toStatus(row);
}
