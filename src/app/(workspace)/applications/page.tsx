import Link from "next/link";
import { currentSession } from "@/lib/auth/service";
import { listCandidateApplications } from "@/lib/recruiting/service";
import { RoleGuard } from "@/components/role-guard";

export const metadata = { title: "My applications" };
const statusLabel = { submitted: "Submitted", reviewing: "Under review", interview: "Interview", offer: "Offer", rejected: "Not selected", withdrawn: "Withdrawn" };
const readableDate = (value: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));

export default async function ApplicationsPage() {
  const user = await currentSession();
  if (user?.role !== "candidate") return <RoleGuard area="applications" requiredRole="candidate" />;
  const applications = await listCandidateApplications(user);
  return <section className="hub-page">
    <header className="hub-header"><div><h1>My applications</h1><p>Track the roles you applied for and see which resume version you sent.</p></div><Link className="button" href="/jobs">Browse jobs</Link></header>
    {applications.length ? <ul className="application-records">{applications.map((item) => <li key={item.id}>
      <h2>{item.jobTitle}</h2><p>{item.company}</p><strong>{statusLabel[item.status]}</strong>
      <dl><div><dt>Resume sent</dt><dd>{item.resumeName}{item.revision === null ? "" : ` · v${item.revision}`}</dd></div><div><dt>Applied</dt><dd>{readableDate(item.submittedAt)}</dd></div><div><dt>Last update</dt><dd>{readableDate(item.updatedAt)}</dd></div></dl>
    </li>)}</ul> : <p>You haven’t applied to any jobs on GetResume AI yet.</p>}
  </section>;
}
