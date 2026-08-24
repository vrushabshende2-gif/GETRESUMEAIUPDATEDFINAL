import { currentSession } from "@/lib/auth/service";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to export your data." }, { status: 401 });
  const payload = {
    exportedAt: new Date().toISOString(),
    user,
    profileContact: db.prepare("SELECT phone_country_code, phone_national_number, address, linkedin, github, website, created_at, updated_at FROM profile_contacts WHERE user_id = ?").get(user.id) || null,
    resumes: db.prepare("SELECT id, name, parent_id, target_job_id, content_json, is_master, created_at, updated_at FROM resumes WHERE owner_id = ?").all(user.id),
    resumeRevisions: db.prepare(["SELECT resume_revisions.id, resume_revisions.resume_id, resume_revisions.revision_number, resume_revisions.content_json, resume_revisions.change_summary, resume_revisions.created_at", "FROM resume_revisions JOIN resumes ON resumes.id = resume_revisions.resume_id WHERE resumes.owner_id = ? ORDER BY resume_revisions.created_at ASC"].join(" ")).all(user.id),
    atsScoreHistory: db.prepare("SELECT resume_id, job_label, overall_score, report_json, created_at FROM ats_score_history WHERE user_id = ? ORDER BY created_at ASC").all(user.id),
    careerProfile: db.prepare("SELECT content_json, created_at, updated_at FROM career_profiles WHERE user_id = ?").get(user.id) || null,
    applications: db.prepare("SELECT id, job_id, resume_id, resume_revision_id, status, created_at, updated_at FROM job_applications WHERE user_id = ? ORDER BY created_at ASC").all(user.id),
    assessmentAttempts: db.prepare("SELECT assessment_id, score, verified_at, created_at FROM assessment_attempts WHERE user_id = ?").all(user.id),
    organizations: db.prepare(["SELECT organizations.id, organizations.name, organizations.slug, organization_memberships.role", "FROM organization_memberships JOIN organizations ON organizations.id = organization_memberships.organization_id", "WHERE organization_memberships.user_id = ?"].join(" ")).all(user.id),
    auditEvents: db.prepare("SELECT action, resource_type, resource_id, metadata_json, created_at FROM audit_logs WHERE user_id = ? ORDER BY created_at ASC").all(user.id),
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
