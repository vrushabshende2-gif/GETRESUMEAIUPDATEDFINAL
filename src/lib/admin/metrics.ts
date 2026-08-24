import { db } from "@/lib/db";
import { normalizeResumeDocument, type ResumeDocument } from "@/lib/resume";

export type AdminResumeRecord = {
  id: string;
  name: string;
  title: string;
  isMaster: boolean;
  updatedAt: string;
  latestAtsScore: number | null;
  document: ResumeDocument;
};

export type AdminCandidateActivity = {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
  lastLoginAt: string | null;
  resumes: AdminResumeRecord[];
};

export type AdminAiOperations = {
  total: number;
  complete: number;
  cached: number;
  failed: number;
  pending: number;
  inputTokensEstimate: number;
  outputTokensEstimate: number;
  averageLatencyMs: number | null;
};

function count(query: string, ...params: unknown[]) {
  return (db.prepare(query).get(...params) as { total: number }).total;
}

function resumeRecordsFor(candidateId: string): AdminResumeRecord[] {
  const rows = db.prepare("SELECT id, name, content_json, is_master, updated_at FROM resumes WHERE owner_id = ? ORDER BY is_master DESC, updated_at DESC")
    .all(candidateId) as { id: string; name: string; content_json: string; is_master: number; updated_at: string }[];
  return rows.flatMap((row) => {
    try {
      const document = normalizeResumeDocument(JSON.parse(row.content_json) as ResumeDocument);
      const score = db.prepare("SELECT overall_score FROM ats_score_history WHERE resume_id = ? ORDER BY created_at DESC LIMIT 1").get(row.id) as { overall_score: number } | undefined;
      return [{ id: row.id, name: row.name, title: document.title || "Untitled resume", isMaster: Boolean(row.is_master), updatedAt: row.updated_at, latestAtsScore: score?.overall_score ?? null, document }];
    } catch {
      return [];
    }
  });
}

export function getAdminCandidateActivity(candidateId?: string): AdminCandidateActivity[] {
  const where = candidateId ? " AND id = ?" : "";
  const users = db.prepare("SELECT id, full_name, email, created_at, last_login_at FROM users WHERE role = 'candidate'" + where + " ORDER BY last_login_at IS NULL, last_login_at DESC, created_at DESC LIMIT 100")
    .all(...(candidateId ? [candidateId] : [])) as { id: string; full_name: string; email: string; created_at: string; last_login_at: string | null }[];
  return users.map((user) => ({ id: user.id, fullName: user.full_name, email: user.email, createdAt: user.created_at, lastLoginAt: user.last_login_at, resumes: resumeRecordsFor(user.id) }));
}

export function getAdminCandidate(candidateId: string) {
  return getAdminCandidateActivity(candidateId)[0] || null;
}

export function getAdminMetrics() {
  const ai = db.prepare([
    "SELECT COUNT(*) AS total,",
    "SUM(CASE WHEN status = 'complete' THEN 1 ELSE 0 END) AS complete,",
    "SUM(CASE WHEN status = 'cached' THEN 1 ELSE 0 END) AS cached,",
    "SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,",
    "SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,",
    "COALESCE(SUM(input_tokens_estimate), 0) AS input_tokens_estimate,",
    "COALESCE(SUM(output_tokens_estimate), 0) AS output_tokens_estimate,",
    "AVG(CASE WHEN completed_at IS NOT NULL THEN (julianday(completed_at) - julianday(created_at)) * 86400000 END) AS average_latency_ms",
    "FROM ai_generations",
  ].join(" ")).get() as {
    total: number;
    complete: number | null;
    cached: number | null;
    failed: number | null;
    pending: number | null;
    input_tokens_estimate: number;
    output_tokens_estimate: number;
    average_latency_ms: number | null;
  };
  return {
    users: count("SELECT COUNT(*) AS total FROM users"),
    candidates: count("SELECT COUNT(*) AS total FROM users WHERE role = 'candidate'"),
    recruiters: count("SELECT COUNT(*) AS total FROM users WHERE role = 'recruiter'"),
    organizations: count("SELECT COUNT(*) AS total FROM organizations"),
    resumes: count("SELECT COUNT(*) AS total FROM resumes"),
    reviewShares: count("SELECT COUNT(*) AS total FROM review_shares"),
    assessmentAttempts: count("SELECT COUNT(*) AS total FROM assessment_attempts"),
    openJobs: count("SELECT COUNT(*) AS total FROM jobs WHERE status = 'published'"),
    ai: {
      total: ai.total,
      complete: ai.complete || 0,
      cached: ai.cached || 0,
      failed: ai.failed || 0,
      pending: ai.pending || 0,
      inputTokensEstimate: ai.input_tokens_estimate,
      outputTokensEstimate: ai.output_tokens_estimate,
      averageLatencyMs: ai.average_latency_ms === null ? null : Math.round(ai.average_latency_ms),
    } satisfies AdminAiOperations,
  };
}
