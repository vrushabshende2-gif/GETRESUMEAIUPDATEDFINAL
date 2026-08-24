import type { SessionUser } from "@/lib/auth/service";
import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";

import { assessmentCatalog, findAssessment } from "./catalog";

export type AssessmentAttemptSummary = { assessmentId: string; score: number; verified: boolean; completedAt: string };

export async function assessmentAttemptsFor(user: SessionUser): Promise<AssessmentAttemptSummary[]> {
  const attempts = await db.all<{ assessment_id: string; score: number; verified_at: string | null; created_at: string }>(["SELECT assessment_id, score, verified_at, created_at", "FROM assessment_attempts WHERE user_id = ?", "ORDER BY created_at DESC"].join(" "), [user.id]);
  return attempts.map((row) => {
    return { assessmentId: row.assessment_id, score: row.score, verified: Boolean(row.verified_at), completedAt: row.created_at };
  });
}

export async function gradeAssessment(user: SessionUser, assessmentId: string, answers: number[]) {
  if (user.role !== "candidate") throw new Error("Assessments are available to candidate accounts.");
  const assessment = findAssessment(assessmentId);
  if (!assessment || !Array.isArray(answers) || answers.length !== assessment.questions.length || answers.some((answer) => !Number.isInteger(answer))) throw new Error("Submit one answer to each assessment question.");
  const correct = assessment.questions.filter((question, index) => question.answer === answers[index]).length;
  const score = Math.round((correct / assessment.questions.length) * 100);
  const verifiedAt = score >= 67 ? new Date().toISOString() : null;
  const createdAt = new Date().toISOString();
  await db.run("INSERT INTO assessment_attempts (id, assessment_id, user_id, score, verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?)", [randomToken(16), assessment.id, user.id, score, verifiedAt, createdAt]);
  return { assessmentId, score, verified: Boolean(verifiedAt), completedAt: createdAt } satisfies AssessmentAttemptSummary;
}

export async function verifiedCompetenciesForUser(userId: string) {
  const attempts = await db.all<{ assessment_id: string }>("SELECT DISTINCT assessment_id FROM assessment_attempts WHERE user_id = ? AND verified_at IS NOT NULL", [userId]);
  const verifiedIds = new Set(attempts.map((attempt) => attempt.assessment_id));
  return assessmentCatalog.filter((assessment) => verifiedIds.has(assessment.id)).map((assessment) => assessment.competency);
}
