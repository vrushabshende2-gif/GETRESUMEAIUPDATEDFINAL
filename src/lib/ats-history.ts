import { createHash } from "node:crypto";

import { analyzeResume } from "@/lib/ats";
import { randomToken } from "@/lib/auth/security";
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import type { AtsReport, ResumeDocument } from "@/lib/resume";

export type AtsScoreHistoryEntry = {
  id: string;
  jobLabel: string;
  overall: number;
  createdAt: string;
  report: AtsReport;
};

function inputHash(resume: ResumeDocument, jobDescription: string) {
  return createHash("sha256").update(JSON.stringify({ resume, jobDescription })).digest("hex");
}

function jobLabel(jobDescription: string) {
  return jobDescription.split(/\r?\n/).map((line) => line.trim()).find(Boolean)?.slice(0, 100) || "Untitled target role";
}

export function recordAtsScore(user: SessionUser, resume: ResumeDocument, jobDescription: string) {
  const hash = inputHash(resume, jobDescription);
  const existing = db.prepare("SELECT id, job_label, overall_score, report_json, created_at FROM ats_score_history WHERE resume_id = ? AND input_hash = ? LIMIT 1")
    .get(resume.id, hash) as { id: string; job_label: string; overall_score: number; report_json: string; created_at: string } | undefined;
  if (existing) return { id: existing.id, jobLabel: existing.job_label, overall: existing.overall_score, createdAt: existing.created_at, report: JSON.parse(existing.report_json) as AtsReport } satisfies AtsScoreHistoryEntry;
  const report = analyzeResume(resume, jobDescription);
  const entry: AtsScoreHistoryEntry = { id: randomToken(16), jobLabel: jobLabel(jobDescription), overall: report.overall, createdAt: new Date().toISOString(), report };
  db.prepare("INSERT INTO ats_score_history (id, user_id, resume_id, input_hash, job_label, overall_score, report_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(entry.id, user.id, resume.id, hash, entry.jobLabel, entry.overall, JSON.stringify(report), entry.createdAt);
  return entry;
}

export function listAtsScoreHistory(user: SessionUser, resumeId: string): AtsScoreHistoryEntry[] {
  return db.prepare("SELECT id, job_label, overall_score, report_json, created_at FROM ats_score_history WHERE user_id = ? AND resume_id = ? ORDER BY created_at DESC LIMIT 24")
    .all(user.id, resumeId)
    .flatMap((row) => {
      const entry = row as { id: string; job_label: string; overall_score: number; report_json: string; created_at: string };
      try { return [{ id: entry.id, jobLabel: entry.job_label, overall: entry.overall_score, createdAt: entry.created_at, report: JSON.parse(entry.report_json) as AtsReport }]; } catch { return []; }
    });
}
