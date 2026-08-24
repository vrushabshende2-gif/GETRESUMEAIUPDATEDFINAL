import { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { getResumeWorkspace } from "@/lib/db/resumes";
import { ResumeDocument, normalizeResumeDocument, sampleResume } from "@/lib/resume";

export type CandidateResumeOverview = {
  id: string;
  name: string;
  title: string;
  isMaster: boolean;
  updatedAt: string;
  latestAtsScore: number | null;
  targetLabel: string;
};

export type MarketSkillSignal = {
  label: string;
  count: number;
};

export type MarketWeekSignal = {
  label: string;
  count: number;
};

export type CandidateDashboardData = {
  resumes: CandidateResumeOverview[];
  market: {
    jobCount: number;
    weeklyOpenings: MarketWeekSignal[];
    skills: MarketSkillSignal[];
  };
};

type ResumeRow = {
  id: string;
  name: string;
  is_master: number;
  content_json: string;
  target_job_id: string | null;
  updated_at: string;
};

const trackedSkills = [
  { label: "SQL", terms: ["sql", "postgres", "mysql", "snowflake", "bigquery"] },
  { label: "Python", terms: ["python", "pandas", "numpy"] },
  { label: "JavaScript", terms: ["javascript", "typescript", "react", "node.js", "nodejs"] },
  { label: "Cloud", terms: ["aws", "azure", "gcp", "cloud"] },
  { label: "Data analysis", terms: ["data analysis", "analytics", "tableau", "power bi"] },
  { label: "Product strategy", terms: ["product strategy", "product roadmap", "product management"] },
  { label: "Customer research", terms: ["user research", "customer research", "customer discovery"] },
  { label: "Leadership", terms: ["leadership", "stakeholder management", "team leadership"] },
];

function parseResume(content: string): ResumeDocument {
  try {
    return normalizeResumeDocument(JSON.parse(content));
  } catch {
    return normalizeResumeDocument(sampleResume);
  }
}

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function startOfWeek(date: Date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - result.getDay());
  return result;
}

function shortWeekLabel(date: Date) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(date);
}

function getMarketSignals() {
  const currentWeek = startOfWeek(new Date());
  const firstWeek = new Date(currentWeek);
  firstWeek.setDate(firstWeek.getDate() - 5 * 7);
  const since = firstWeek.toISOString();
  const jobs = db
    .prepare(
      `SELECT title, description, created_at
       FROM jobs
       WHERE status = 'published' AND created_at >= ?`,
    )
    .all(since) as Array<{ title: string; description: string; created_at: string }>;

  const weeklyOpenings = Array.from({ length: 6 }, (_, index) => {
    const week = new Date(firstWeek);
    week.setDate(week.getDate() + index * 7);
    const nextWeek = new Date(week);
    nextWeek.setDate(nextWeek.getDate() + 7);
    const count = jobs.filter((job) => {
      const createdAt = new Date(job.created_at).getTime();
      return createdAt >= week.getTime() && createdAt < nextWeek.getTime();
    }).length;
    return { label: shortWeekLabel(week), count };
  });

  const skills = trackedSkills
    .map((skill) => {
      const count = jobs.filter((job) => {
        const text = `${job.title} ${job.description}`.toLowerCase();
        return skill.terms.some((term) => text.includes(term));
      }).length;
      return { label: skill.label, count };
    })
    .filter((skill) => skill.count > 0)
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
    .slice(0, 6);

  return { jobCount: jobs.length, weeklyOpenings, skills };
}

export function getCandidateDashboard(user: SessionUser): CandidateDashboardData {
  // Ensures an existing account receives the clean starter migration before listing work.
  getResumeWorkspace(user);

  const resumeRows = db
    .prepare(
      `SELECT id, name, is_master, content_json, target_job_id, updated_at
       FROM resumes
       WHERE owner_id = ?
       ORDER BY is_master DESC, updated_at DESC`,
    )
    .all(user.id) as ResumeRow[];

  const latestScore = db.prepare(
    `SELECT overall_score
     FROM ats_score_history
     WHERE user_id = ? AND resume_id = ?
     ORDER BY created_at DESC
     LIMIT 1`);

  const resumes = resumeRows.map((row) => {
    const document = parseResume(row.content_json);
    const score = latestScore.get(user.id, row.id) as { overall_score: number } | undefined;
    return {
      id: row.id,
      name: row.name,
      title: document.title || "Professional title not set",
      isMaster: Boolean(row.is_master),
      updatedAt: row.updated_at,
      latestAtsScore: score?.overall_score ?? null,
      targetLabel: row.target_job_id ? "Tailored application resume" : "Master resume",
    };
  });

  return { resumes, market: getMarketSignals() };
}

export const candidateDashboardInternals = {
  dateKey,
  startOfWeek,
};
