import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";

export type TaskKind = "cleanup_expired_auth" | "ai_generation";

type TaskRow = {
  id: string;
  kind: TaskKind;
  payload_json: string;
  attempts: number;
};

export type BackgroundTask = {
  id: string;
  kind: TaskKind;
  payload: Record<string, unknown>;
  attempts: number;
};

const taskLeaseMs = 10 * 60_000;

function now() { return new Date().toISOString(); }

function reclaimExpiredLeases() {
  const timestamp = now();
  const staleBefore = new Date(Date.now() - taskLeaseMs).toISOString();
  db.prepare([
    "UPDATE background_tasks SET",
    "status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'pending' END,",
    "run_after = CASE WHEN attempts >= 5 THEN run_after ELSE ? END,",
    "locked_at = NULL,",
    "completed_at = CASE WHEN attempts >= 5 THEN ? ELSE completed_at END,",
    "error_message = COALESCE(error_message, 'Worker lease expired before task completion.')",
    "WHERE status = 'running' AND (locked_at IS NULL OR locked_at < ?)",
  ].join(" ")).run(timestamp, timestamp, staleBefore);
}

export function enqueueTask(input: { kind: TaskKind; payload?: Record<string, unknown>; runAfter?: string; dedupeKey?: string }) {
  const existing = input.dedupeKey ? db.prepare("SELECT id, status FROM background_tasks WHERE dedupe_key = ? LIMIT 1").get(input.dedupeKey) as { id: string; status: "pending" | "running" | "complete" | "failed" } | undefined : undefined;
  if (existing?.status === "pending" || existing?.status === "running") return existing.id;
  if (existing) {
    db.prepare([
      "UPDATE background_tasks SET kind = ?, payload_json = ?, status = 'pending', attempts = 0, run_after = ?, locked_at = NULL, completed_at = NULL, error_message = NULL, created_at = ?",
      "WHERE id = ?",
    ].join(" ")).run(input.kind, JSON.stringify(input.payload || {}), input.runAfter || now(), now(), existing.id);
    return existing.id;
  }
  const id = randomToken(16);
  db.prepare([
    "INSERT INTO background_tasks (id, kind, payload_json, dedupe_key, status, attempts, run_after, created_at)",
    "VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)",
  ].join(" ")).run(id, input.kind, JSON.stringify(input.payload || {}), input.dedupeKey || null, input.runAfter || now(), now());
  return id;
}

export function claimNextTask(): BackgroundTask | null {
  return db.transaction(() => {
    reclaimExpiredLeases();
    const row = db.prepare([
      "SELECT id, kind, payload_json, attempts FROM background_tasks",
      "WHERE status = 'pending' AND run_after <= ? ORDER BY run_after ASC, created_at ASC LIMIT 1",
    ].join(" ")).get(now()) as TaskRow | undefined;
    if (!row) return null;
    const update = db.prepare("UPDATE background_tasks SET status = 'running', attempts = attempts + 1, locked_at = ? WHERE id = ? AND status = 'pending'")
      .run(now(), row.id);
    if (!update.changes) return null;
    try {
      return { id: row.id, kind: row.kind, payload: JSON.parse(row.payload_json) as Record<string, unknown>, attempts: row.attempts + 1 };
    } catch {
      return { id: row.id, kind: row.kind, payload: {}, attempts: row.attempts + 1 };
    }
  })();
}

export const taskQueueInternals = { taskLeaseMs };

export function completeTask(taskId: string) {
  db.prepare("UPDATE background_tasks SET status = 'complete', completed_at = ?, error_message = NULL WHERE id = ?").run(now(), taskId);
}

export function failTask(taskId: string, attempts: number, error: unknown) {
  const message = error instanceof Error ? error.message.slice(0, 500) : "Task execution failed.";
  if (attempts >= 5) {
    db.prepare("UPDATE background_tasks SET status = 'failed', completed_at = ?, error_message = ? WHERE id = ?").run(now(), message, taskId);
    return;
  }
  const retryAt = new Date(Date.now() + Math.min(60 * 60_000, 60_000 * 2 ** attempts)).toISOString();
  db.prepare("UPDATE background_tasks SET status = 'pending', run_after = ?, locked_at = NULL, error_message = ? WHERE id = ?")
    .run(retryAt, message, taskId);
}
