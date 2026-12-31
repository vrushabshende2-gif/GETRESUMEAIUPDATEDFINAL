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

async function count(query: string, ...params: (string | number | null)[]) {
  return (await db.get<{ total: number }>(query, params))?.total || 0;
}

async function resumeRecordsFor(candidateId: string): Promise<AdminResumeRecord[]> {
  const rows = await db.all<{ id: string; name: string; content_json: string; is_master: number; updated_at: string }>("SELECT id, name, content_json, is_master, updated_at FROM resumes WHERE owner_id = ? ORDER BY is_master DESC, updated_at DESC", [candidateId]);
  return (await Promise.all(rows.map(async (row) => {
    try {
      const document = normalizeResumeDocument(JSON.parse(row.content_json) as ResumeDocument);
      const score = await db.get<{ overall_score: number }>("SELECT overall_score FROM ats_score_history WHERE resume_id = ? ORDER BY created_at DESC LIMIT 1", [row.id]);
      return { id: row.id, name: row.name, title: document.title || "Untitled resume", isMaster: Boolean(row.is_master), updatedAt: row.updated_at, latestAtsScore: score?.overall_score ?? null, document };
    } catch {
      return null;
    }
  }))).filter((resume): resume is AdminResumeRecord => resume !== null);
}

export async function getAdminCandidateActivity(candidateId?: string): Promise<AdminCandidateActivity[]> {
  const where = candidateId ? " AND id = ?" : "";
  const users = await db.all<{ id: string; full_name: string; email: string; created_at: string; last_login_at: string | null }>("SELECT id, full_name, email, created_at, last_login_at FROM users WHERE role = 'candidate'" + where + " ORDER BY last_login_at IS NULL, last_login_at DESC, created_at DESC LIMIT 100", candidateId ? [candidateId] : []);
  return Promise.all(users.map(async (user) => ({ id: user.id, fullName: user.full_name, email: user.email, createdAt: user.created_at, lastLoginAt: user.last_login_at, resumes: await resumeRecordsFor(user.id) })));
}

export async function getAdminCandidate(candidateId: string) {
  return (await getAdminCandidateActivity(candidateId))[0] || null;
}

export async function listAdminCandidateSummaries(search: string, page: number) {
  const size = 25;
  const pattern = `%${search.toLowerCase().replace(/[!%_]/g, "!$&")}%`;
  const filter = search ? " AND (LOWER(u.full_name) LIKE ? ESCAPE '!' OR LOWER(u.email) LIKE ? ESCAPE '!')" : "";
  const values = search ? [pattern, pattern] : [];
  const total = await count("SELECT COUNT(*) AS total FROM users u WHERE u.role = 'candidate'" + filter, ...values);
  const pageCount = Math.max(1, Math.ceil(total / size));
  const currentPage = Math.min(pageCount, Math.max(1, page));
  const items = await db.all<{ id: string; full_name: string; last_login_at: string | null; resume_count: number; last_resume_at: string | null }>(`
    SELECT u.id, u.full_name, u.last_login_at,
          (SELECT COUNT(*) FROM resumes r WHERE r.owner_id = u.id) AS resume_count,
          (SELECT MAX(r.updated_at) FROM resumes r WHERE r.owner_id = u.id) AS last_resume_at
    FROM users u WHERE u.role = 'candidate'${filter}
    ORDER BY u.last_login_at IS NULL, u.last_login_at DESC, u.created_at DESC, u.id LIMIT ? OFFSET ?`,
  [...values, size, (currentPage - 1) * size]);
  return { items, total, pageCount, page: currentPage };
}

export async function getAdminMetrics() {
  const generations = await db.all<{ status: "complete" | "cached" | "failed" | "pending"; input_tokens_estimate: number; output_tokens_estimate: number; created_at: string; completed_at: string | null }>("SELECT status, input_tokens_estimate, output_tokens_estimate, created_at, completed_at FROM ai_generations");
  const completedLatencies = generations.flatMap((generation) => {
    if (!generation.completed_at) return [];
    const milliseconds = new Date(generation.completed_at).getTime() - new Date(generation.created_at).getTime();
    return Number.isFinite(milliseconds) && milliseconds >= 0 ? [milliseconds] : [];
  });
  const [users, candidates, recruiters, organizations, resumes, reviewShares, assessmentAttempts, openJobs] = await Promise.all([
    count("SELECT COUNT(*) AS total FROM users"),
    count("SELECT COUNT(*) AS total FROM users WHERE role = 'candidate'"),
    count("SELECT COUNT(*) AS total FROM users WHERE role = 'recruiter'"),
    count("SELECT COUNT(*) AS total FROM organizations"),
    count("SELECT COUNT(*) AS total FROM resumes"),
    count("SELECT COUNT(*) AS total FROM review_shares"),
    count("SELECT COUNT(*) AS total FROM assessment_attempts"),
    count("SELECT COUNT(*) AS total FROM jobs WHERE status = 'published'"),
  ]);
  return {
    users, candidates, recruiters, organizations, resumes, reviewShares, assessmentAttempts, openJobs,
    ai: {
      total: generations.length,
      complete: generations.filter((generation) => generation.status === "complete").length,
      cached: generations.filter((generation) => generation.status === "cached").length,
      failed: generations.filter((generation) => generation.status === "failed").length,
      pending: generations.filter((generation) => generation.status === "pending").length,
      inputTokensEstimate: generations.reduce((total, generation) => total + generation.input_tokens_estimate, 0),
      outputTokensEstimate: generations.reduce((total, generation) => total + generation.output_tokens_estimate, 0),
      averageLatencyMs: completedLatencies.length ? Math.round(completedLatencies.reduce((total, milliseconds) => total + milliseconds, 0) / completedLatencies.length) : null,
    } satisfies AdminAiOperations,
  };
}
