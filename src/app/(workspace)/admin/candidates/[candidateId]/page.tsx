import Link from "next/link";
import { notFound } from "next/navigation";

import { RoleGuard } from "@/components/role-guard";
import { currentSession } from "@/lib/auth/service";
import { getAdminCandidate } from "@/lib/admin/metrics";
import { recordAuditEvent } from "@/lib/audit";

export default async function AdminCandidatePage({ params }: { params: Promise<{ candidateId: string }> }) {
  const user = await currentSession();
  if (user?.role !== "admin") return <RoleGuard area="candidate records" requiredRole="admin" />;
  const { candidateId } = await params;
  const candidate = await getAdminCandidate(candidateId);
  if (!candidate) notFound();
  await recordAuditEvent({ userId: user.id, action: "admin.candidate_record_viewed", resourceType: "user", resourceId: candidateId });
  return <section className="hub-page admin-detail-page"><Link href="/admin" className="admin-back">← Back to administration</Link><header className="hub-header"><div><p className="hub-eyebrow">Candidate record</p><h1>{candidate.fullName}<br /><em>Résumé history.</em></h1><p>{candidate.email} · Last sign-in: {candidate.lastLoginAt ? new Date(candidate.lastLoginAt).toLocaleString() : "Not signed in yet"}</p></div></header><div className="admin-resume-list">{candidate.resumes.map((record) => <article className="admin-resume-record" key={record.id}><header><div><p>{record.isMaster ? "Master résumé" : "Tailored résumé"}</p><h2>{record.name}</h2><span>Updated {new Date(record.updatedAt).toLocaleString()} · {record.latestAtsScore === null ? "No target score yet" : `Latest ATS evidence score ${record.latestAtsScore}/100`}</span></div></header><div className="admin-resume-preview"><div><h3>{record.document.name}</h3><p>{record.document.title}</p><small>{[record.document.email, record.document.phone, record.document.location, record.document.linkedin, record.document.github, record.document.website].filter(Boolean).join(" · ")}</small></div>{record.document.summary ? <section><h4>Profile</h4><p>{record.document.summary}</p></section> : null}{record.document.experience.length ? <section><h4>Experience</h4>{record.document.experience.map((experience) => <div key={experience.id}><b>{experience.role} · {experience.company}</b><small>{experience.dates} · {experience.location}</small><ul>{experience.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul></div>)}</section> : null}{record.document.projects.length ? <section><h4>Projects</h4>{record.document.projects.map((project) => <div key={project.id}><b>{project.name}</b><small>{project.dates}</small><p>{project.description}</p></div>)}</section> : null}{record.document.skills.length ? <section><h4>Skills</h4><p>{record.document.skills.join(" · ")}</p></section> : null}{record.document.education.length ? <section><h4>Education</h4>{record.document.education.map((education, index) => <p key={`${education.school}-${index}`}><b>{education.degree}</b> · {education.school} · {education.dates}</p>)}</section> : null}</div></article>)}</div></section>;
}
