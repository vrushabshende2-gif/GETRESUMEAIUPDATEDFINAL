import type { SessionUser } from "@/lib/auth/service";
import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";

import { assessmentCatalog, findAssessment } from "./catalog";

export type AssessmentAttemptSummary = { assessmentId: string; score: number; verified: boolean; completedAt: string };

export function assessmentAttemptsFor(user: SessionUser): AssessmentAttemptSummary[] {
  return db.prepare(["SELECT assessment_id, score, verified_at, created_at", "FROM assessment_attempts WHERE user_id = ?", "ORDER BY created_at DESC"].join(" ")).all(user.id).map((attempt) => {
    const row = attempt as { assessment_id: string; score: number; verified_at: string | null; created_at: string };
    return { assessmentId: row.assessment_id, score: row.score, verified: Boolean(row.verified_at), completedAt: row.created_at };
  });
}

export function gradeAssessment(user: SessionUser, assessmentId: string, answers: number[]) {
  if (user.role !== "candidate") throw new Error("Assessments are available to candidate accounts.");
  const assessment = findAssessment(assessmentId);
  if (!assessment || !Array.isArray(answers) || answers.length !== assessment.questions.length || answers.some((answer) => !Number.isInteger(answer))) throw new Error("Submit one answer to each assessment question.");
  const correct = assessment.questions.filter((question, index) => question.answer === answers[index]).length;
  const score = Math.round((correct / assessment.questions.length) * 100);
  const verifiedAt = score >= 67 ? new Date().toISOString() : null;
  const createdAt = new Date().toISOString();
  db.prepare("INSERT INTO assessment_attempts (id, assessment_id, user_id, score, verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(randomToken(16), assessment.id, user.id, score, verifiedAt, createdAt);
  return { assessmentId, score, verified: Boolean(verifiedAt), completedAt: createdAt } satisfies AssessmentAttemptSummary;
}

export function verifiedCompetenciesForUser(userId: string) {
  const verifiedIds = new Set((db.prepare("SELECT DISTINCT assessment_id FROM assessment_attempts WHERE user_id = ? AND verified_at IS NOT NULL").all(userId) as { assessment_id: string }[]).map((attempt) => attempt.assessment_id));
  return assessmentCatalog.filter((assessment) => verifiedIds.has(assessment.id)).map((assessment) => assessment.competency);
}
