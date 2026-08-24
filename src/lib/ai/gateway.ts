import { createHash } from "node:crypto";

import { recordAuditEvent } from "@/lib/audit";
import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";
import { configuredGeminiModel, generateResumeAssistantWithGemini, generateWithGemini, resumeAssistantPromptVersion, resumeDraftPromptVersion } from "@/lib/ai/gemini";
import type { ResumeDocument } from "@/lib/resume";

const cacheLifetimeMs = 1000 * 60 * 60 * 24;

type GenerationRow = { id: string; output_json: string | null; created_at: string };

function hashInput(resume: ResumeDocument | null, jobDescription: string, context = "") {
  return createHash("sha256").update(JSON.stringify({
    title: resume?.title || null,
    summary: resume?.summary || null,
    skills: resume?.skills || null,
    experience: resume?.experience || null,
    education: resume?.education || null,
    jobDescription,
    context,
  })).digest("hex");
}

function tokenEstimate(value: string) {
  return Math.ceil(value.length / 4);
}

function now() { return new Date().toISOString(); }

export async function runCachedAiGeneration<T>(input: { userId: string; resume: ResumeDocument | null; jobDescription: string; context?: string; task: string; promptVersion: string; generate: () => Promise<T> }) {
  const { task, promptVersion } = input;
  const model = configuredGeminiModel();
  const inputHash = hashInput(input.resume, input.jobDescription, input.context);
  const cacheCutoff = new Date(Date.now() - cacheLifetimeMs).toISOString();
  const cached = db.prepare([
    "SELECT id, output_json, created_at FROM ai_generations",
    "WHERE user_id = ? AND task = ? AND prompt_version = ? AND input_hash = ?",
    "AND status IN ('complete', 'cached') AND created_at >= ? AND output_json IS NOT NULL",
    "ORDER BY created_at DESC LIMIT 1",
  ].join(" ")).get(input.userId, task, promptVersion, inputHash, cacheCutoff) as GenerationRow | undefined;
  const traceId = randomToken(16);
  if (cached?.output_json) {
    db.prepare([
      "INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, cached_from_id, output_json, input_tokens_estimate, output_tokens_estimate, created_at, completed_at)",
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'cached', ?, ?, ?, ?, ?, ?)",
    ].join(" ")).run(traceId, input.userId, input.resume?.id || null, task, promptVersion, inputHash, model, cached.id, cached.output_json, 0, 0, now(), now());
    return { value: JSON.parse(cached.output_json) as T, traceId, cached: true, promptVersion, model };
  }

  const createdAt = now();
  const inputTokensEstimate = tokenEstimate(JSON.stringify({ resume: input.resume, jobDescription: input.jobDescription, context: input.context || "" }));
  db.prepare([
    "INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, input_tokens_estimate, created_at)",
    "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
  ].join(" ")).run(traceId, input.userId, input.resume?.id || null, task, promptVersion, inputHash, model, inputTokensEstimate, createdAt);
  try {
    const value = await input.generate();
    const outputJson = JSON.stringify(value);
    db.prepare([
      "UPDATE ai_generations SET status = 'complete', output_json = ?, output_tokens_estimate = ?, completed_at = ?",
      "WHERE id = ?",
    ].join(" ")).run(outputJson, tokenEstimate(outputJson), now(), traceId);
    recordAuditEvent({ action: "ai." + task + ".completed", resourceType: "ai_generation", resourceId: traceId, userId: input.userId, metadata: { model, promptVersion } });
    return { value, traceId, cached: false, promptVersion, model };
  } catch (error) {
    db.prepare("UPDATE ai_generations SET status = 'failed', completed_at = ? WHERE id = ?").run(now(), traceId);
    recordAuditEvent({ action: "ai." + task + ".failed", resourceType: "ai_generation", resourceId: traceId, userId: input.userId, metadata: { model, promptVersion } });
    throw error;
  }
}

export function generateResumeDraft(input: { userId: string; resume: ResumeDocument; jobDescription: string }) {
  return runCachedAiGeneration({
    ...input,
    task: "resume_draft",
    promptVersion: resumeDraftPromptVersion,
    generate: () => generateWithGemini(input.resume, input.jobDescription),
  });
}

export function generateResumeAssistant(input: { userId: string; resume: ResumeDocument; jobDescription: string; userMessage: string }) {
  return runCachedAiGeneration({
    ...input,
    context: input.userMessage,
    task: "resume_assistant",
    promptVersion: resumeAssistantPromptVersion,
    generate: () => generateResumeAssistantWithGemini(input.resume, input.jobDescription, input.userMessage),
  });
}

export function getAiGenerationForUser<T>(userId: string, resumeId: string, traceId: string, task: string): T {
  const row = db.prepare("SELECT output_json FROM ai_generations WHERE id = ? AND user_id = ? AND resume_id = ? AND task = ? AND status IN ('complete', 'cached') LIMIT 1")
    .get(traceId, userId, resumeId, task) as { output_json: string | null } | undefined;
  if (!row?.output_json) throw new Error("That AI suggestion is no longer available. Generate it again before applying.");
  return JSON.parse(row.output_json) as T;
}
