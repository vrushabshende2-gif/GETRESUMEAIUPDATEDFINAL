import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const temporaryPaths: string[] = [];
const previousDatabasePath = process.env.DATABASE_PATH;

async function freshQueue() {
  const directory = mkdtempSync(join(tmpdir(), "getresume-tasks-"));
  temporaryPaths.push(directory);
  process.env.DATABASE_PATH = join(directory, "getresume.db");
  delete (globalThis as { getResumeDatabase?: unknown }).getResumeDatabase;
  vi.resetModules();
  const database = await import("@/lib/db");
  const queue = await import("@/lib/tasks/queue");
  const worker = await import("@/lib/tasks/worker");
  const rateLimit = await import("@/lib/ai/rate-limit");
  return { database, queue, worker, rateLimit };
}

afterEach(() => {
  const globalDatabase = globalThis as { getResumeDatabase?: { close: () => void } };
  globalDatabase.getResumeDatabase?.close();
  delete globalDatabase.getResumeDatabase;
  for (const path of temporaryPaths.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = previousDatabasePath;
});

describe("durable background tasks", () => {
  it("deduplicates and completes expired-auth cleanup tasks", async () => {
    const { database, queue, worker } = await freshQueue();
    const past = new Date(Date.now() - 60_000).toISOString();
    database.db.prepare("INSERT INTO otp_challenges (id, email, purpose, code_hash, attempts, expires_at, created_at) VALUES (?, ?, 'verify_email', ?, 0, ?, ?)")
      .run("expired-otp", "candidate@example.com", "hash", past, past);
    const firstId = await queue.enqueueTask({ kind: "cleanup_expired_auth", dedupeKey: "cleanup-expired-auth" });
    const secondId = await queue.enqueueTask({ kind: "cleanup_expired_auth", dedupeKey: "cleanup-expired-auth" });
    expect(secondId).toBe(firstId);
    await expect(worker.runPendingTasks()).resolves.toEqual({ completed: 1, failed: 0 });
    expect(database.db.prepare("SELECT id FROM otp_challenges WHERE id = 'expired-otp'").get()).toBeUndefined();
    expect(database.db.prepare("SELECT status FROM background_tasks WHERE id = ?").get(firstId)).toEqual({ status: "complete" });
  });

  it("persists only a hashed rate-limit key", async () => {
    const { database, rateLimit } = await freshQueue();
    await expect(rateLimit.consumeRateLimit("email:candidate@example.com", 2, 60_000)).resolves.toBe(true);
    await expect(rateLimit.consumeRateLimit("email:candidate@example.com", 2, 60_000)).resolves.toBe(true);
    await expect(rateLimit.consumeRateLimit("email:candidate@example.com", 2, 60_000)).resolves.toBe(false);
    const row = database.db.prepare("SELECT key_hash, hits FROM rate_limit_counters").get() as { key_hash: string; hits: number };
    expect(row).toMatchObject({ hits: 2 });
    expect(row.key_hash).not.toContain("candidate@example.com");
  });

  it("reclaims a task when a worker lease expires before completion", async () => {
    const { database, queue } = await freshQueue();
    const taskId = await queue.enqueueTask({ kind: "cleanup_expired_auth", runAfter: new Date(Date.now() - 1_000).toISOString() });
    await expect(queue.claimNextTask()).resolves.toMatchObject({ id: taskId, attempts: 1 });

    const expiredLock = new Date(Date.now() - queue.taskQueueInternals.taskLeaseMs - 1_000).toISOString();
    database.db.prepare("UPDATE background_tasks SET locked_at = ? WHERE id = ?").run(expiredLock, taskId);

    await expect(queue.claimNextTask()).resolves.toMatchObject({ id: taskId, attempts: 2 });
  });

  it("marks an abandoned task failed after its retry budget is exhausted", async () => {
    const { database, queue } = await freshQueue();
    const taskId = await queue.enqueueTask({ kind: "cleanup_expired_auth", runAfter: new Date(Date.now() - 1_000).toISOString() });
    await expect(queue.claimNextTask()).resolves.toMatchObject({ id: taskId, attempts: 1 });

    const expiredLock = new Date(Date.now() - queue.taskQueueInternals.taskLeaseMs - 1_000).toISOString();
    database.db.prepare("UPDATE background_tasks SET attempts = 5, locked_at = ? WHERE id = ?").run(expiredLock, taskId);

    await expect(queue.claimNextTask()).resolves.toBeNull();
    expect(database.db.prepare("SELECT status, completed_at FROM background_tasks WHERE id = ?").get(taskId)).toMatchObject({ status: "failed" });
  });
});
