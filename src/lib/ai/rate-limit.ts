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
export function consumeRateLimit(key: string, limit = 8, windowMs = 60_000) {
  try {
    const timestamp = Date.now();
    const hash = keyHash(key);
    return db.transaction(() => {
      const current = db.prepare("SELECT hits, reset_at FROM rate_limit_counters WHERE key_hash = ?").get(hash) as { hits: number; reset_at: string } | undefined;
      const resetAt = new Date(timestamp + windowMs).toISOString();
      if (!current || new Date(current.reset_at).getTime() <= timestamp) {
        db.prepare([
          "INSERT INTO rate_limit_counters (key_hash, hits, reset_at, updated_at) VALUES (?, 1, ?, ?)",
          "ON CONFLICT(key_hash) DO UPDATE SET hits = 1, reset_at = excluded.reset_at, updated_at = excluded.updated_at",
        ].join(" ")).run(hash, resetAt, new Date(timestamp).toISOString());
        return true;
      }
      if (current.hits >= limit) return false;
      db.prepare("UPDATE rate_limit_counters SET hits = hits + 1, updated_at = ? WHERE key_hash = ?")
        .run(new Date(timestamp).toISOString(), hash);
      return true;
    })();
  } catch {
    return consumeFallback(key, limit, windowMs);
  }
}
