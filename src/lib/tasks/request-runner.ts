import { runPendingTasks } from "@/lib/tasks/worker";

/**
 * Serverless hosts do not keep an in-process worker alive. A generation-status
 * request therefore advances one durable task before it reads its own status.
 * The task remains leased and retryable in the database if the invocation ends.
 */
export async function runOnePendingTaskFromRequest() {
  if (process.env.DISABLE_REQUEST_TASK_RUNNER === "true") return null;
  try {
    return await runPendingTasks(1);
  } catch {
    // The subsequent status read returns the durable state and remains safe if
    // a transient database or provider error prevented this processing pass.
    return null;
  }
}
