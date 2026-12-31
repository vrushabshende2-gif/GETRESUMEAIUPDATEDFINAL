import { analyzeResume } from "@/lib/ats";
import { verifiedCompetenciesForUser } from "@/lib/assessments/service";
import { currentPlatformSettings } from "@/lib/admin/management";
import { recordAuditEvent } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth/service";
import { randomToken } from "@/lib/auth/security";
import { db } from "@/lib/db";
import { getCareerProfile, getMasterResume, getResumeForUser } from "@/lib/db/resumes";
import { semanticMatch } from "@/lib/matching";
import type { ResumeDocument } from "@/lib/resume";

type JobRow = { id: string; title: string; company: string; location: string; employment_type: string; description: string; status: "draft" | "published" | "closed"; created_at: string };
type JobDetails = { title: string; company: string; location: string; description: string; employmentType?: string };

export type PublicJob = Pick<JobRow, "id" | "title" | "company" | "location" | "employment_type" | "description" | "created_at">;
export type CandidateJobMatch = PublicJob & { score: number; semanticScore: number; verifiedSignals: string[]; strengths: string[]; gaps: string[]; applicationStatus: ApplicationStatus | null };
export type ApplicationStatus = "submitted" | "reviewing" | "interview" | "offer" | "rejected" | "withdrawn";
export type CandidateApplication = { id: string; jobTitle: string; company: string; resumeName: string; revision: number | null; status: ApplicationStatus; submittedAt: string; updatedAt: string };

type ApplicationRow = { id: string; job_id: string; user_id: string; resume_id: string; resume_revision_id: string | null; status: ApplicationStatus; created_at: string; updated_at: string };
type CandidateResumeRow = { candidate_id: string; full_name: string; resume_id: string; content_json: string; updated_at: string };
type CandidateResumeMatch = {
  candidateId: string;
  name: string;
  resumeId: string;
  resume: ResumeDocument;
  updatedAt: string;
  score: number;
  semanticScore: number;
  verifiedSignals: string[];
  matched: string[];
  missing: string[];
};

export type RecruiterCandidate = { id: string; resumeId: string; name: string; role: string; score: number; semanticScore: number; verifiedSignals: string[]; fit: string; initials: string; color: "orange" | "aqua" | "plum" };
export type RecruiterApplication = { id: string; candidateName: string; candidateRole: string; jobTitle: string; status: ApplicationStatus; revisionNumber: number | null; createdAt: string; updatedAt: string };
export type RecruiterJobAnalytics = { jobId: string; title: string; applicants: number; averageFit: number; commonGap: string; funnel: Record<ApplicationStatus, number> };
export type RecruiterDashboardData = { organizationName: string; organizationVerified: boolean; rankingJobTitle: string | null; jobs: JobRow[]; candidates: RecruiterCandidate[]; applications: RecruiterApplication[]; jobAnalytics: RecruiterJobAnalytics[]; qualifiedPool: number; averageFit: number; commonGap: string };
export type RecruiterCandidateProfile = {
  id: string;
  name: string;
  title: string;
  summary: string;
  skills: string[];
  experience: ResumeDocument["experience"];
  projects: Array<Pick<ResumeDocument["projects"][number], "id" | "name" | "dates" | "description" | "bullets">>;
  education: ResumeDocument["education"];
  certifications: Array<Pick<ResumeDocument["certifications"][number], "id" | "name" | "issuer" | "date">>;
  match: { score: number; semanticScore: number; verifiedSignals: string[]; matched: string[]; missing: string[]; targetJobTitle: string | null };
};

export function recruiterVisibleResume(resume: ResumeDocument) {
  return {
    title: resume.title || "Candidate",
    summary: resume.summary,
    skills: resume.skills,
    experience: resume.experience,
    projects: resume.projects.map(({ id, name, dates, description, bullets }) => ({ id, name, dates, description, bullets })),
    education: resume.education,
    certifications: resume.certifications.map(({ id, name, issuer, date }) => ({ id, name, issuer, date })),
  };
}

function now() { return new Date().toISOString(); }
function initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "GR"; }
async function verifiedSignalsForRole(userId: string, jobDescription: string) {
  const normalizedJob = jobDescription.toLowerCase();
  const signals = (await verifiedCompetenciesForUser(userId)).filter((competency) => competency.toLowerCase().split(/\s+/).some((term) => term.length > 3 && normalizedJob.includes(term)));
  return { signals, boost: Math.min(8, signals.length * 4) };
}
function blendedScore(atsScore: number, semanticScore: number, verifiedBoost: number) { return Math.min(100, Math.round(atsScore * .84 + semanticScore * .12 + verifiedBoost)); }
async function organizationFor(user: SessionUser) {
  const existing = await db.get<{ id: string; name: string }>(["SELECT organizations.id, organizations.name", "FROM organization_memberships JOIN organizations ON organizations.id = organization_memberships.organization_id", "WHERE organization_memberships.user_id = ? LIMIT 1"].join(" "), [user.id]);
  if (existing) return existing;
  if (user.role !== "recruiter" && user.role !== "admin") throw new Error("Recruiter access is required.");
  const id = randomToken(16);
  const name = user.fullName + " hiring team";
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + user.id.slice(0, 6);
  await db.transaction(async (transaction) => {
    await transaction.run("INSERT INTO organizations (id, name, slug, created_at) VALUES (?, ?, ?, ?)", [id, name, slug, now()]);
    await transaction.run("INSERT INTO organization_memberships (organization_id, user_id, role) VALUES (?, ?, 'owner')", [id, user.id]);
  });
  return { id, name };
}

async function applicationsForOrganization(organizationId: string): Promise<RecruiterApplication[]> {
  const rows = await db.all<{ id: string; status: ApplicationStatus; created_at: string; updated_at: string; full_name: string; job_title: string; frozen_content_json: string; revision_number: number | null }>([
    "SELECT job_applications.id, job_applications.status, job_applications.created_at, job_applications.updated_at,",
    "users.full_name, jobs.title AS job_title, COALESCE(resume_revisions.content_json, resumes.content_json) AS frozen_content_json, resume_revisions.revision_number",
    "FROM job_applications JOIN jobs ON jobs.id = job_applications.job_id",
    "JOIN users ON users.id = job_applications.user_id JOIN resumes ON resumes.id = job_applications.resume_id",
    "LEFT JOIN resume_revisions ON resume_revisions.id = job_applications.resume_revision_id",
    "WHERE jobs.organization_id = ? ORDER BY job_applications.updated_at DESC LIMIT 100",
  ].join(" "), [organizationId]);
  return rows.flatMap((row) => {
    try {
      const resume = JSON.parse(row.frozen_content_json) as ResumeDocument;
      return [{ id: row.id, candidateName: row.full_name, candidateRole: resume.title || "Candidate", jobTitle: row.job_title, status: row.status, revisionNumber: row.revision_number, createdAt: row.created_at, updatedAt: row.updated_at }];
    } catch {
      return [];
    }
  });
}

async function discoverableCandidateResumes(): Promise<CandidateResumeRow[]> {
  if (!(await currentPlatformSettings()).marketplaceDiscoveryEnabled) return [];
  return db.all<CandidateResumeRow>([
    "SELECT users.id AS candidate_id, users.full_name, resumes.id AS resume_id, resumes.content_json, resumes.updated_at",
    "FROM users JOIN resumes ON resumes.owner_id = users.id",
    "WHERE users.role = 'candidate' AND users.is_discoverable = 1",
    "ORDER BY resumes.updated_at DESC LIMIT 300",
  ].join(" "));
}

async function bestResumeMatchesForJob(rows: CandidateResumeRow[], job: Pick<JobRow, "title" | "description"> | null): Promise<CandidateResumeMatch[]> {
  const bestByCandidate = new Map<string, CandidateResumeMatch>();
  for (const row of rows) {
    try {
      const resume = JSON.parse(row.content_json) as ResumeDocument;
      const report = job ? analyzeResume(resume, job.description) : null;
      const semantic = job ? semanticMatch(resume, job.description) : { score: 0 };
      const verified = job ? await verifiedSignalsForRole(row.candidate_id, job.description) : { signals: [], boost: 0 };
      const match: CandidateResumeMatch = {
        candidateId: row.candidate_id,
        name: row.full_name,
        resumeId: row.resume_id,
        resume,
        updatedAt: row.updated_at,
        score: report && job ? blendedScore(report.overall, semantic.score, verified.boost) : 0,
        semanticScore: semantic.score,
        verifiedSignals: verified.signals,
        matched: report?.matched || [],
        missing: report?.missing || [],
      };
      const previous = bestByCandidate.get(match.candidateId);
      if (!previous || match.score > previous.score || (match.score === previous.score && match.updatedAt > previous.updatedAt)) {
        bestByCandidate.set(match.candidateId, match);
      }
    } catch {
      // A malformed legacy document must not block rankings for other candidates.
    }
  }
  return [...bestByCandidate.values()].toSorted((left, right) => right.score - left.score || right.updatedAt.localeCompare(left.updatedAt));
}

export async function getRecruiterDashboard(user: SessionUser): Promise<RecruiterDashboardData> {
  const organization = await organizationFor(user);
  const organizationVerified = Boolean(await db.get("SELECT organization_id FROM verified_organizations WHERE organization_id = ?", [organization.id]));
  const jobs = await db.all<JobRow>("SELECT id, title, company, location, employment_type, description, status, created_at FROM jobs WHERE organization_id = ? ORDER BY created_at DESC", [organization.id]);
  const primaryJob = jobs.find((job) => job.status === "published");
  const sourceCandidateResumes = organizationVerified ? await discoverableCandidateResumes() : [];
  const jobAnalytics = await Promise.all(jobs.map(async (job) => {
    const funnel: Record<ApplicationStatus, number> = { submitted: 0, reviewing: 0, interview: 0, offer: 0, rejected: 0, withdrawn: 0 };
    const applicationRows = await db.all<{ status: ApplicationStatus }>("SELECT status FROM job_applications WHERE job_id = ?", [job.id]);
    for (const application of applicationRows) funnel[application.status] += 1;
    const gapCountsForJob = new Map<string, number>();
    const matches = await bestResumeMatchesForJob(sourceCandidateResumes, job);
    for (const match of matches) for (const gap of match.missing) gapCountsForJob.set(gap, (gapCountsForJob.get(gap) || 0) + 1);
    const averageFit = matches.length ? Math.round(matches.reduce((sum, match) => sum + match.score, 0) / matches.length) : 0;
    return { jobId: job.id, title: job.title, applicants: applicationRows.length, averageFit, commonGap: [...gapCountsForJob.entries()].toSorted((left, right) => right[1] - left[1])[0]?.[0] || "No pool gap yet", funnel } satisfies RecruiterJobAnalytics;
  }));

  const bestMatches = primaryJob ? await bestResumeMatchesForJob(sourceCandidateResumes, primaryJob) : [];
  const gapCounts = new Map<string, number>();
  for (const match of bestMatches) for (const gap of match.missing) gapCounts.set(gap, (gapCounts.get(gap) || 0) + 1);
  const candidates = bestMatches.map((match, index) => {
    const matched = match.matched.slice(0, 2).join(" and ");
    return {
      id: match.candidateId,
      resumeId: match.resumeId,
      name: match.name,
      role: match.resume.title || "Candidate",
      score: match.score,
      semanticScore: match.semanticScore,
      verifiedSignals: match.verifiedSignals,
      fit: matched ? "Evidence for " + matched : "Profile available for role review",
      initials: initials(match.name),
      color: (["orange", "aqua", "plum"] as const)[index % 3],
    } satisfies RecruiterCandidate;
  });
  const averageFit = candidates.length ? Math.round(candidates.reduce((sum, candidate) => sum + candidate.score, 0) / candidates.length) : 0;
  const commonGap = [...gapCounts.entries()].toSorted((left, right) => right[1] - left[1])[0]?.[0] || "No common gap yet";
  return { organizationName: organization.name, organizationVerified, rankingJobTitle: primaryJob?.title ?? null, jobs, candidates, applications: await applicationsForOrganization(organization.id), jobAnalytics, qualifiedPool: candidates.length, averageFit, commonGap };
}

/**
 * Returns only the career evidence a discoverable candidate chose to surface.
 * Contact channels stay in the candidate's protected profile and are never
 * serialized into the recruiter workspace.
 */
export async function getRecruiterCandidateProfile(user: SessionUser, candidateId: string, resumeId?: string): Promise<RecruiterCandidateProfile | null> {
  if (user.role !== "recruiter" && user.role !== "admin") throw new Error("Recruiter access is required.");
  if (!(await currentPlatformSettings()).marketplaceDiscoveryEnabled) return null;
  const organization = await organizationFor(user);
  if (!(await db.get("SELECT organization_id FROM verified_organizations WHERE organization_id = ?", [organization.id]))) return null;
  const requestedResumeId = resumeId?.trim();
  const candidate = requestedResumeId
    ? await db.get<{ id: string; full_name: string; content_json: string }>([
      "SELECT users.id, users.full_name, resumes.content_json",
      "FROM users JOIN resumes ON resumes.owner_id = users.id",
      "WHERE users.id = ? AND resumes.id = ? AND users.role = 'candidate' AND users.is_discoverable = 1 LIMIT 1",
    ].join(" "), [candidateId, requestedResumeId])
    : await db.get<{ id: string; full_name: string; content_json: string }>([
      "SELECT users.id, users.full_name, resumes.content_json",
      "FROM users JOIN resumes ON resumes.owner_id = users.id AND resumes.is_master = 1",
      "WHERE users.id = ? AND users.role = 'candidate' AND users.is_discoverable = 1 LIMIT 1",
    ].join(" "), [candidateId]);
  if (!candidate) return null;

  try {
    const resume = JSON.parse(candidate.content_json) as ResumeDocument;
    const targetJob = await db.get<{ title: string; description: string }>("SELECT title, description FROM jobs WHERE organization_id = ? AND status = 'published' ORDER BY created_at DESC LIMIT 1", [organization.id]);
    const report = targetJob ? analyzeResume(resume, targetJob.description) : null;
    const semantic = targetJob ? semanticMatch(resume, targetJob.description) : { score: 0 };
    const verified = targetJob ? await verifiedSignalsForRole(candidate.id, targetJob.description) : { signals: [], boost: 0 };
    return {
      id: candidate.id,
      name: candidate.full_name,
      ...recruiterVisibleResume(resume),
      match: {
        score: report && targetJob ? blendedScore(report.overall, semantic.score, verified.boost) : 0,
        semanticScore: semantic.score,
        verifiedSignals: verified.signals,
        matched: report?.matched || [],
        missing: report?.missing || [],
        targetJobTitle: targetJob?.title || null,
      },
    };
  } catch {
    return null;
  }
}

export async function getPublicJobs(): Promise<PublicJob[]> {
  return db.all<PublicJob>("SELECT id, title, company, location, employment_type, description, created_at FROM jobs WHERE status = 'published' ORDER BY created_at DESC LIMIT 50");
}

export async function getPublishedJob(jobId: string): Promise<PublicJob | null> {
  return (await db.get<PublicJob>("SELECT id, title, company, location, employment_type, description, created_at FROM jobs WHERE id = ? AND status = 'published' LIMIT 1", [jobId])) || null;
}

export async function listCandidateApplications(user: SessionUser): Promise<CandidateApplication[]> {
  if (user.role !== "candidate") throw new Error("Candidate access is required.");
  return db.all<CandidateApplication>(`
    SELECT a.id, j.title AS "jobTitle", j.company, r.name AS "resumeName", rv.revision_number AS revision,
           a.status, a.created_at AS "submittedAt", a.updated_at AS "updatedAt"
    FROM job_applications a JOIN jobs j ON a.job_id = j.id
    JOIN resumes r ON a.resume_id = r.id
    LEFT JOIN resume_revisions rv ON a.resume_revision_id = rv.id
    WHERE a.user_id = ? ORDER BY a.updated_at DESC, a.id DESC`, [user.id]);
}

export async function getCandidateJobFeed(user: SessionUser): Promise<{ masterResumeId: string; jobs: CandidateJobMatch[] }> {
  if (user.role !== "candidate") throw new Error("Candidate access is required.");
  const [resume, profile, jobs, applications] = await Promise.all([
    getMasterResume(user),
    getCareerProfile(user),
    getPublicJobs(),
    db.all<ApplicationRow>("SELECT id, job_id, user_id, resume_id, resume_revision_id, status, created_at, updated_at FROM job_applications WHERE user_id = ?", [user.id]),
  ]);
  const applicationsByJob = new Map(applications.map((application) => [application.job_id, application]));
  const matches = await Promise.all(jobs.map(async (job) => {
    const report = analyzeResume(resume, job.description);
    const semantic = semanticMatch(resume, job.description);
    const verified = await verifiedSignalsForRole(user.id, job.description);
    const preferenceMatch = [
      ...profile.preferences.roles.map((role) => job.title.toLowerCase().includes(role.toLowerCase())),
      ...profile.preferences.locations.map((location) => job.location.toLowerCase().includes(location.toLowerCase())),
    ].some(Boolean);
    return {
      ...job,
      score: Math.min(100, blendedScore(report.overall, semantic.score, verified.boost) + (preferenceMatch ? 4 : 0)),
      semanticScore: semantic.score,
      verifiedSignals: verified.signals,
      strengths: [
        ...(preferenceMatch ? ["Matches a saved career preference"] : []),
        ...semantic.matchedConcepts.slice(0, 1).map((concept) => "Semantic alignment for " + concept),
        ...verified.signals.slice(0, 2).map((signal) => "Verified " + signal + " signal"),
        ...report.requirements.filter((item) => item.status === "matched").slice(0, 3).map((item) => "Evidence for " + item.requirement),
      ].slice(0, 3),
      gaps: [...report.requirements.filter((item) => item.status === "missing").slice(0, 2).map((item) => "Strengthen " + item.requirement + " only if you can support it"), ...semantic.missingConcepts.slice(0, 1).map((concept) => "Show " + concept + " only where your experience supports it")].slice(0, 3),
      applicationStatus: applicationsByJob.get(job.id)?.status || null,
    } satisfies CandidateJobMatch;
  }));
  matches.sort((left, right) => right.score - left.score);
  return { masterResumeId: resume.id, jobs: matches };
}

export async function submitCandidateApplication(user: SessionUser, input: { jobId: string; resumeId?: string; expectedUpdatedAt?: string }) {
  if (user.role !== "candidate") throw new Error("Only candidate accounts can submit an application.");
  const job = await getPublishedJob(input.jobId);
  if (!job) throw new Error("That job is not accepting applications.");
  const master = input.resumeId ? null : await getMasterResume(user);
  const resume = await getResumeForUser(user, input.resumeId || master!.id);
  const timestamp = now();
  return db.transaction(async (transaction) => {
    const lock = transaction.dialect === "postgres" ? " FOR UPDATE" : "";
    if (!(await transaction.get("SELECT id FROM jobs WHERE id = ? AND status = 'published'" + lock, [job.id]))) throw new Error("That job is no longer accepting applications.");
    const saved = await transaction.get<{ updated_at: string }>("SELECT updated_at FROM resumes WHERE id = ? AND owner_id = ?" + lock, [resume.id, user.id]);
    if (!saved || (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== saved.updated_at)) throw new Error("This resume changed. Reopen it before applying.");
    const latestRevision = await transaction.get<{ id: string }>("SELECT id FROM resume_revisions WHERE resume_id = ? ORDER BY revision_number DESC LIMIT 1", [resume.id]);
    const existing = await transaction.get<{ id: string; status: ApplicationStatus }>("SELECT id, status FROM job_applications WHERE job_id = ? AND user_id = ? LIMIT 1", [job.id, user.id]);
    if (existing && existing.status !== "withdrawn") throw new Error("You have already applied to this role.");
    const id = existing?.id || randomToken(16);
    if (existing) {
      await transaction.run("UPDATE job_applications SET resume_id = ?, resume_revision_id = ?, status = 'submitted', updated_at = ? WHERE id = ?", [resume.id, latestRevision?.id || null, timestamp, id]);
    } else {
      await transaction.run("INSERT INTO job_applications (id, job_id, user_id, resume_id, resume_revision_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)", [id, job.id, user.id, resume.id, latestRevision?.id || null, timestamp, timestamp]);
    }
    await recordAuditEvent({ action: "application.submitted", resourceType: "job_application", resourceId: id, userId: user.id, metadata: { jobId: job.id, resumeId: resume.id } }, transaction);
    return { id, jobId: job.id, resumeId: resume.id, status: "submitted" as const, createdAt: timestamp };
  });
}

export async function updateApplicationStatus(user: SessionUser, applicationId: string, status: ApplicationStatus) {
  if (user.role !== "recruiter" && user.role !== "admin") throw new Error("Recruiter access is required.");
  const application = await db.get<{ id: string }>([
    "SELECT job_applications.id, jobs.organization_id FROM job_applications JOIN jobs ON jobs.id = job_applications.job_id",
    "JOIN organization_memberships ON organization_memberships.organization_id = jobs.organization_id",
    "WHERE job_applications.id = ? AND organization_memberships.user_id = ? LIMIT 1",
  ].join(" "), [applicationId, user.id]);
  if (!application) throw new Error("That application is not in your organization.");
  await db.run("UPDATE job_applications SET status = ?, updated_at = ? WHERE id = ?", [status, now(), applicationId]);
  await recordAuditEvent({ action: "application.status_updated", resourceType: "job_application", resourceId: applicationId, userId: user.id, metadata: { status } });
  return { id: applicationId, status };
}

function normalizedJobDetails(input: JobDetails) {
  const title = input.title.trim();
  const company = input.company.trim();
  const location = input.location.trim();
  const description = input.description.trim();
  if (title.length < 3 || title.length > 120 || company.length < 2 || company.length > 120 || location.length < 2 || location.length > 120 || description.length < 80 || description.length > 12000) throw new Error("Add a title, company, location, and a job description of at least 80 characters.");
  return { title, company, location, description, employment_type: input.employmentType === "Part-time" || input.employmentType === "Contract" ? input.employmentType : "Full-time" };
}

export async function postRecruiterJob(user: SessionUser, input: JobDetails) {
  const organization = await organizationFor(user);
  const job: JobRow = { id: randomToken(16), ...normalizedJobDetails(input), status: "published", created_at: now() };
  await db.run("INSERT INTO jobs (id, organization_id, title, company, location, employment_type, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [job.id, organization.id, job.title, job.company, job.location, job.employment_type, job.description, job.status, job.created_at]);
  await recordAuditEvent({ action: "job.published", resourceType: "job", resourceId: job.id, userId: user.id, organizationId: organization.id });
  return job;
}

export async function manageRecruiterJob(user: SessionUser, jobId: string, update: { details: JobDetails } | { status: JobRow["status"] }) {
  if (user.role !== "recruiter" && user.role !== "admin") throw new Error("Recruiter access is required.");
  const organization = await organizationFor(user);
  return db.transaction(async (transaction) => {
    const lock = transaction.dialect === "postgres" ? " FOR UPDATE" : "";
    const job = await transaction.get<JobRow>("SELECT id, title, company, location, employment_type, description, status, created_at FROM jobs WHERE id = ? AND organization_id = ?" + lock, [jobId, organization.id]);
    if (!job) throw new Error("That job is not part of your organization.");
    const changed = { ...job, ...("details" in update ? normalizedJobDetails(update.details) : { status: update.status }) };
    await transaction.run("UPDATE jobs SET title = ?, company = ?, location = ?, employment_type = ?, description = ?, status = ? WHERE id = ? AND organization_id = ?", [changed.title, changed.company, changed.location, changed.employment_type, changed.description, changed.status, jobId, organization.id]);
    await recordAuditEvent({ action: "details" in update ? "job.edited" : "job.status_updated", resourceType: "job", resourceId: jobId, userId: user.id, organizationId: organization.id, metadata: { status: changed.status } }, transaction);
    return changed;
  });
}
