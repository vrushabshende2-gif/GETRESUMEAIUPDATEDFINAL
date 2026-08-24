import { db } from "@/lib/db";
import { recordResumeDraftGenerationFailure, runResumeDraftGenerationTask } from "@/lib/ai/jobs";
import { isQueuedAiTaskPayload, recordQueuedAiTaskFailure, runQueuedAiTask } from "@/lib/ai/queued-tasks";
import { claimNextTask, completeTask, failTask, type BackgroundTask } from "@/lib/tasks/queue";

function cleanupExpiredAuth() {
  const timestamp = new Date().toISOString();
  const otp = db.prepare("DELETE FROM otp_challenges WHERE expires_at < ?").run(timestamp).changes;
  const sessions = db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(timestamp).changes;
  return otp + sessions;
}

async function executeTask(task: BackgroundTask) {
  switch (task.kind) {
    case "cleanup_expired_auth": return cleanupExpiredAuth();
    case "ai_generation": return isQueuedAiTaskPayload(task.payload) ? runQueuedAiTask(task.payload) : runResumeDraftGenerationTask(task.payload);
  }
}

export async function runPendingTasks(limit = 20) {
  let completed = 0;
  let failed = 0;
  for (let index = 0; index < limit; index += 1) {
    const task = claimNextTask();
    if (!task) break;
    try {
      await executeTask(task);
      completeTask(task.id);
      completed += 1;
    } catch (error) {
      if (task.kind === "ai_generation") {
        if (isQueuedAiTaskPayload(task.payload)) recordQueuedAiTaskFailure(task.payload, task.attempts);
        else recordResumeDraftGenerationFailure(task.payload, task.attempts);
      }
      failTask(task.id, task.attempts, error);
      failed += 1;
    }
  }
  return { completed, failed };
}
