import { createHash } from "node:crypto";

import { recordAuditEvent } from "@/lib/audit";
import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";
import { sanitizeCareerStrategy, sanitizeInterviewPrep, sanitizeJobDescriptionFeedback, sanitizeResumeAssistantProposal, type CareerStrategy, type InterviewPrep, type JobDescriptionFeedback, type ResumeAssistantProposal } from "@/lib/ai/contracts";
import { careerStrategyPromptVersion, interviewPrepPromptVersion, jobFeedbackPromptVersion } from "@/lib/ai/career";
import { configuredGeminiModel, generateCareerStrategyWithGemini, generateInterviewPrepWithGemini, generateJobFeedbackWithGemini, generateResumeAssistantWithGemini, resumeAssistantPromptVersion } from "@/lib/ai/gemini";
import { enqueueTask } from "@/lib/tasks/queue";
import type { ResumeDocument } from "@/lib/resume";

const cacheLifetimeMs = 24 * 60 * 60 * 1_000;

export type QueuedAiTaskName = "career_strategy" | "interview_prep" | "job_feedback" | "resume_assistant";

type GenerationRow = {
  id: string;
  task: QueuedAiTaskName;
  status: "pending" | "complete" | "failed" | "cached";
  output_json: string | null;
  created_at: string;
};

export type QueuedAiTaskPayload = {
  queuedTask: QueuedAiTaskName;
  generationId: string;
  userId: string;
  resume?: ResumeDocument;
  jobDescription: string;
  userMessage?: string;
};

export type QueuedAiGeneration<T> = {
  id: string;
  task: QueuedAiTaskName;
  status: "pending" | "complete" | "failed";
  value?: T;
};

function now() { return new Date().toISOString(); }

function tokenEstimate(value: string) {
  return Math.ceil(value.length / 4);
}

function hashInput(task: QueuedAiTaskName, resume: ResumeDocument | undefined, jobDescription: string, userMessage = "") {
  return createHash("sha256").update(JSON.stringify({
    task,
    title: resume?.title || null,
    summary: resume?.summary || null,
    skills: resume?.skills || null,
    experience: resume?.experience || null,
    projects: resume?.projects || null,
    education: resume?.education || null,
    certifications: resume?.certifications || null,
    jobDescription,
    userMessage,
  })).digest("hex");
}

function redactResume(resume: ResumeDocument): ResumeDocument {
  return { ...resume, name: "", email: "", phone: "", location: "", website: "", linkedin: "", github: "" };
}

function promptVersionFor(task: QueuedAiTaskName) {
  if (task === "resume_assistant") return resumeAssistantPromptVersion;
  if (task === "career_strategy") return careerStrategyPromptVersion;
  return task === "interview_prep" ? interviewPrepPromptVersion : jobFeedbackPromptVersion;
}

function validateOutput(task: QueuedAiTaskName, value: unknown, resume?: ResumeDocument): CareerStrategy | InterviewPrep | JobDescriptionFeedback | ResumeAssistantProposal {
  if (task === "resume_assistant") {
    if (!resume) throw new Error("Resume assistant output requires a source resume.");
    return sanitizeResumeAssistantProposal(value, resume);
  }
  if (task === "career_strategy") return sanitizeCareerStrategy(value);
  return task === "interview_prep" ? sanitizeInterviewPrep(value) : sanitizeJobDescriptionFeedback(value);
}

function toGeneration<T>(row: GenerationRow): QueuedAiGeneration<T> {
  if (row.status === "complete" || row.status === "cached") {
    if (!row.output_json) return { id: row.id, task: row.task, status: "failed" };
    try {
      const value = row.task === "resume_assistant"
        ? JSON.parse(row.output_json) as ResumeAssistantProposal
        : validateOutput(row.task, JSON.parse(row.output_json));
      return { id: row.id, task: row.task, status: "complete", value: value as T };
    } catch {
      return { id: row.id, task: row.task, status: "failed" };
    }
  }
  return { id: row.id, task: row.task, status: row.status };
}

async function enqueueQueuedAiTask<T>(input: { task: QueuedAiTaskName; userId: string; resume?: ResumeDocument; jobDescription: string; userMessage?: string }): Promise<QueuedAiGeneration<T>> {
  const promptVersion = promptVersionFor(input.task);
  const inputHash = hashInput(input.task, input.resume, input.jobDescription, input.userMessage);
  const cacheCutoff = new Date(Date.now() - cacheLifetimeMs).toISOString();
  const cached = await db.get<GenerationRow>([
    "SELECT id, task, status, output_json, created_at FROM ai_generations",
    "WHERE user_id = ? AND task = ? AND prompt_version = ? AND input_hash = ?",
    "AND status IN ('complete', 'cached') AND created_at >= ? AND output_json IS NOT NULL",
    "ORDER BY created_at DESC LIMIT 1",
  ].join(" "), [input.userId, input.task, promptVersion, inputHash, cacheCutoff]);
  const generationId = randomToken(16);
  if (cached?.output_json) {
    try {
      const value = validateOutput(input.task, JSON.parse(cached.output_json), input.resume);
      const outputJson = JSON.stringify(value);
      await db.run([
        "INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, cached_from_id, output_json, input_tokens_estimate, output_tokens_estimate, created_at, completed_at)",
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'cached', ?, ?, 0, ?, ?, ?)",
      ].join(" "), [generationId, input.userId, input.resume?.id || null, input.task, promptVersion, inputHash, configuredGeminiModel(), cached.id, outputJson, tokenEstimate(outputJson), now(), now()]);
      return { id: generationId, task: input.task, status: "complete", value: value as T };
    } catch {
      // Older synchronous cache rows are untrusted until they meet today's response contract.
    }
  }

  const pending = await db.get<GenerationRow>([
    "SELECT id, task, status, output_json, created_at FROM ai_generations",
    "WHERE user_id = ? AND task = ? AND prompt_version = ? AND input_hash = ? AND status = 'pending'",
    "ORDER BY created_at DESC LIMIT 1",
  ].join(" "), [input.userId, input.task, promptVersion, inputHash]);
  if (pending) return toGeneration<T>(pending);

  const snapshot = input.resume ? redactResume(input.resume) : undefined;
  const timestamp = now();
  await db.transaction(async (transaction) => {
    await transaction.run([
      "INSERT INTO ai_generations (id, user_id, resume_id, task, prompt_version, input_hash, model, status, input_tokens_estimate, created_at)",
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
    ].join(" "), [generationId, input.userId, input.resume?.id || null, input.task, promptVersion, inputHash, configuredGeminiModel(), tokenEstimate(JSON.stringify({ resume: snapshot, jobDescription: input.jobDescription })), timestamp]);
    await enqueueTask({
      kind: "ai_generation",
      payload: { queuedTask: input.task, generationId, userId: input.userId, resume: snapshot, jobDescription: input.jobDescription, userMessage: input.userMessage } satisfies QueuedAiTaskPayload,
      dedupeKey: "ai-generation:" + generationId,
    }, transaction);
    await recordAuditEvent({ action: "ai." + input.task + ".queued", resourceType: "ai_generation", resourceId: generationId, userId: input.userId, metadata: { promptVersion, model: configuredGeminiModel() } }, transaction);
  });
  return { id: generationId, task: input.task, status: "pending" };
}

export async function enqueueInterviewPrepGeneration(input: { userId: string; resume: ResumeDocument; jobDescription: string }) {
  return enqueueQueuedAiTask<InterviewPrep>({ task: "interview_prep", ...input });
}

export async function enqueueCareerStrategyGeneration(input: { userId: string; resume: ResumeDocument; jobDescription: string }) {
  return enqueueQueuedAiTask<CareerStrategy>({ task: "career_strategy", ...input });
}

export async function enqueueResumeAssistantGeneration(input: { userId: string; resume: ResumeDocument; jobDescription: string; userMessage: string }) {
  return enqueueQueuedAiTask<ResumeAssistantProposal>({ task: "resume_assistant", ...input });
}

export async function enqueueJobFeedbackGeneration(input: { userId: string; jobDescription: string }) {
  return enqueueQueuedAiTask<JobDescriptionFeedback>({ task: "job_feedback", ...input });
}

function asPayload(payload: Record<string, unknown>): QueuedAiTaskPayload | null {
  if ((payload.queuedTask !== "career_strategy" && payload.queuedTask !== "interview_prep" && payload.queuedTask !== "job_feedback" && payload.queuedTask !== "resume_assistant") || typeof payload.generationId !== "string" || typeof payload.userId !== "string" || typeof payload.jobDescription !== "string") return null;
  if ((payload.queuedTask === "career_strategy" || payload.queuedTask === "interview_prep" || payload.queuedTask === "resume_assistant") && (!payload.resume || typeof payload.resume !== "object")) return null;
  if (payload.queuedTask === "resume_assistant" && typeof payload.userMessage !== "string") return null;
  return { queuedTask: payload.queuedTask, generationId: payload.generationId, userId: payload.userId, resume: payload.resume as ResumeDocument | undefined, jobDescription: payload.jobDescription, userMessage: typeof payload.userMessage === "string" ? payload.userMessage : undefined };
}

export async function runQueuedAiTask(payload: Record<string, unknown>) {
  const task = asPayload(payload);
  if (!task) throw new Error("Queued AI task has an invalid payload.");
  const generation = await db.get<{ status: GenerationRow["status"] }>("SELECT status FROM ai_generations WHERE id = ? AND user_id = ? AND task = ? LIMIT 1", [task.generationId, task.userId, task.queuedTask]);
  if (!generation) throw new Error("AI generation no longer exists.");
  if (generation.status === "complete" || generation.status === "cached") return;
  const raw = task.queuedTask === "resume_assistant"
    ? await generateResumeAssistantWithGemini(task.resume!, task.jobDescription, task.userMessage!)
    : task.queuedTask === "career_strategy"
    ? await generateCareerStrategyWithGemini(task.resume!, task.jobDescription)
    : task.queuedTask === "interview_prep"
      ? await generateInterviewPrepWithGemini(task.resume!, task.jobDescription)
      : await generateJobFeedbackWithGemini(task.jobDescription);
  const value = validateOutput(task.queuedTask, raw, task.resume);
  const outputJson = JSON.stringify(value);
  await db.run([
    "UPDATE ai_generations SET status = 'complete', output_json = ?, output_tokens_estimate = ?, completed_at = ?",
    "WHERE id = ? AND user_id = ?",
  ].join(" "), [outputJson, tokenEstimate(outputJson), now(), task.generationId, task.userId]);
  await recordAuditEvent({ action: "ai." + task.queuedTask + ".completed", resourceType: "ai_generation", resourceId: task.generationId, userId: task.userId, metadata: { promptVersion: promptVersionFor(task.queuedTask), model: configuredGeminiModel() } });
}

export async function recordQueuedAiTaskFailure(payload: Record<string, unknown>, attempts: number) {
  const task = asPayload(payload);
  if (!task || attempts < 5) return;
  await db.run("UPDATE ai_generations SET status = 'failed', completed_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'", [now(), task.generationId, task.userId]);
  await recordAuditEvent({ action: "ai." + task.queuedTask + ".failed", resourceType: "ai_generation", resourceId: task.generationId, userId: task.userId, metadata: { promptVersion: promptVersionFor(task.queuedTask), attempts } });
}

export function isQueuedAiTaskPayload(payload: Record<string, unknown>) {
  return payload.queuedTask === "career_strategy" || payload.queuedTask === "interview_prep" || payload.queuedTask === "job_feedback" || payload.queuedTask === "resume_assistant";
}

export async function getQueuedAiGeneration<T>(userId: string, generationId: string, expectedTask: QueuedAiTaskName): Promise<QueuedAiGeneration<T> | null> {
  const row = await db.get<GenerationRow>([
    "SELECT id, task, status, output_json, created_at FROM ai_generations",
    "WHERE id = ? AND user_id = ? AND task = ? LIMIT 1",
  ].join(" "), [generationId, userId, expectedTask]);
  if (!row) return null;
  if (row.status === "pending") {
    const background = await db.get<{ status: string }>("SELECT status FROM background_tasks WHERE dedupe_key = ? LIMIT 1", ["ai-generation:" + generationId]);
    if (background?.status === "failed") {
      await db.run("UPDATE ai_generations SET status = 'failed', completed_at = ? WHERE id = ? AND status = 'pending'", [now(), generationId]);
      return { id: generationId, task: expectedTask, status: "failed" };
    }
  }
  return toGeneration<T>(row);
}
