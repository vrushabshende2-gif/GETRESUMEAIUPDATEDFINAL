import Link from "next/link";
import { notFound } from "next/navigation";
import { currentSession } from "@/lib/auth/service";
import { getResumeForUser, getResumeWorkspace } from "@/lib/db/resumes";
import { recruiterVisibleResume } from "@/lib/recruiting/service";

export const metadata = { title: "Recruiter visibility preview" };

export default async function RecruiterPreviewPage({ searchParams }: { searchParams: Promise<{ resume?: string }> }) {
  const user = await currentSession();
  if (user?.role !== "candidate") notFound();
  const { resume: resumeId } = await searchParams;
  const workspace = await getResumeWorkspace(user);
  const current = workspace.resumes.find(({ id }) => id === resumeId);
  const resume = recruiterVisibleResume(current ? await getResumeForUser(user, current.id) : workspace.activeResume);
  return <section className="hub-page">
    <header className="hub-header"><div><h1>Recruiter preview</h1><p>Verified recruiters can see this content if you enable discovery. The resume surfaced can vary by role.</p></div><Link href="/settings" className="button button--subtle">Back to Settings</Link></header>
    <form action="/settings/recruiter-preview" className="studio-review-actions"><label>Resume <select name="resume" defaultValue={current?.id ?? workspace.activeResume.id}>{workspace.resumes.map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.revisionNumber}</option>)}</select></label><button className="button button--subtle">Show preview</button></form>
    <article className="admin-resume-preview">
      <h2>{user.fullName}</h2><p>{resume.title}</p>
      {resume.summary ? <section><h3>Profile</h3><p>{resume.summary}</p></section> : null}
      {resume.skills.length ? <section><h3>Skills</h3><p>{resume.skills.join(" · ")}</p></section> : null}
      {resume.experience.length ? <section><h3>Experience</h3>{resume.experience.map((item) => <div key={item.id}><b>{item.role} · {item.company}</b><p>{[item.dates, item.location].filter(Boolean).join(" · ")}</p><ul>{item.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul></div>)}</section> : null}
      {resume.projects.length ? <section><h3>Projects</h3>{resume.projects.map((item) => <div key={item.id}><b>{item.name}</b><p>{item.description} {item.dates}</p><ul>{item.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul></div>)}</section> : null}
      {resume.education.length ? <section><h3>Education</h3>{resume.education.map((item, index) => <p key={index}>{[item.degree, item.school, item.dates].filter(Boolean).join(" · ")}</p>)}</section> : null}
      {resume.certifications.length ? <section><h3>Certifications</h3>{resume.certifications.map((item) => <p key={item.id}>{[item.name, item.issuer, item.date].filter(Boolean).join(" · ")}</p>)}</section> : null}
    </article>
  </section>;
}
