import { createHash } from "node:crypto";

import { db } from "@/lib/db";

type Bucket = { count: number; resetAt: number };

const fallbackBuckets = new Map<string, Bucket>();

function keyHash(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

function consumeFallback(key: string, limit: number, windowMs: number) {
  const timestamp = Date.now();
  const bucket = fallbackBuckets.get(key);
  if (!bucket || bucket.resetAt < timestamp) {
    fallbackBuckets.set(key, { count: 1, resetAt: timestamp + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * Persists hashed counters so limits survive a restart. The in-memory fallback
 * keeps security-sensitive routes available during a brief database outage.
 */
export async function consumeRateLimit(key: string, limit = 8, windowMs = 60_000) {
  try {
    const timestamp = Date.now();
    const hash = keyHash(key);
    return db.transaction(async (transaction) => {
      const current = await transaction.get<{ hits: number; reset_at: string }>("SELECT hits, reset_at FROM rate_limit_counters WHERE key_hash = ?", [hash]);
      const resetAt = new Date(timestamp + windowMs).toISOString();
      if (!current || new Date(current.reset_at).getTime() <= timestamp) {
        await transaction.run([
          "INSERT INTO rate_limit_counters (key_hash, hits, reset_at, updated_at) VALUES (?, 1, ?, ?)",
          "ON CONFLICT(key_hash) DO UPDATE SET hits = 1, reset_at = excluded.reset_at, updated_at = excluded.updated_at",
        ].join(" "), [hash, resetAt, new Date(timestamp).toISOString()]);
        return true;
      }
      if (current.hits >= limit) return false;
      await transaction.run("UPDATE rate_limit_counters SET hits = hits + 1, updated_at = ? WHERE key_hash = ?", [new Date(timestamp).toISOString(), hash]);
      return true;
    });
  } catch {
    return consumeFallback(key, limit, windowMs);
  }
}
