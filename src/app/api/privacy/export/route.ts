import { currentSession } from "@/lib/auth/service";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to export your data." }, { status: 401 });
  const [profileContact, resumes, resumeRevisions, atsScoreHistory, careerProfile, applications, assessmentAttempts, organizations, auditEvents] = await Promise.all([
    db.get("SELECT phone_country_code, phone_national_number, address, linkedin, github, website, created_at, updated_at FROM profile_contacts WHERE user_id = ?", [user.id]),
    db.all("SELECT resumes.id, name, parent_id, target_job_id, content_json, is_master, created_at, updated_at, resume_targets.title AS target_title, resume_targets.company AS target_company, resume_targets.description AS target_description FROM resumes LEFT JOIN resume_targets ON resumes.id = resume_targets.resume_id WHERE owner_id = ?", [user.id]),
    db.all(["SELECT resume_revisions.id, resume_revisions.resume_id, resume_revisions.revision_number, resume_revisions.content_json, resume_revisions.change_summary, resume_revisions.created_at", "FROM resume_revisions JOIN resumes ON resumes.id = resume_revisions.resume_id WHERE resumes.owner_id = ? ORDER BY resume_revisions.created_at ASC"].join(" "), [user.id]),
    db.all("SELECT resume_id, job_label, overall_score, report_json, created_at FROM ats_score_history WHERE user_id = ? ORDER BY created_at ASC", [user.id]),
    db.get("SELECT content_json, created_at, updated_at FROM career_profiles WHERE user_id = ?", [user.id]),
    db.all("SELECT id, job_id, resume_id, resume_revision_id, status, created_at, updated_at FROM job_applications WHERE user_id = ? ORDER BY created_at ASC", [user.id]),
    db.all("SELECT assessment_id, score, verified_at, created_at FROM assessment_attempts WHERE user_id = ?", [user.id]),
    db.all(["SELECT organizations.id, organizations.name, organizations.slug, organization_memberships.role", "FROM organization_memberships JOIN organizations ON organizations.id = organization_memberships.organization_id", "WHERE organization_memberships.user_id = ?"].join(" "), [user.id]),
    db.all("SELECT action, resource_type, resource_id, metadata_json, created_at FROM audit_logs WHERE user_id = ? ORDER BY created_at ASC", [user.id]),
  ]);
  const payload = {
    exportedAt: new Date().toISOString(),
    user,
    profileContact: profileContact || null,
    resumes,
    resumeRevisions,
    atsScoreHistory,
    careerProfile: careerProfile || null,
    applications,
    assessmentAttempts,
    organizations,
    auditEvents,
  };
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": "attachment; filename=getresume-data-export.json",
      "Cache-Control": "no-store",
    },
  });
}
