import Link from "next/link";
import { notFound } from "next/navigation";

import { RecruiterCandidateProfileView } from "@/components/recruiter-candidate-profile";
import { RoleGuard } from "@/components/role-guard";
import { currentSession } from "@/lib/auth/service";
import { getRecruiterCandidateProfile } from "@/lib/recruiting/service";

export default async function RecruiterCandidatePage({ params, searchParams }: { params: Promise<{ candidateId: string }>; searchParams: Promise<{ resume?: string }> }) {
  const user = await currentSession();
  if (!user || (user.role !== "recruiter" && user.role !== "admin")) {
    return <RoleGuard area="candidate evidence" requiredRole="recruiter" />;
  }

  const { candidateId } = await params;
  const { resume } = await searchParams;
  const candidate = await getRecruiterCandidateProfile(user, candidateId, resume);
  if (!candidate) notFound();

  return <main className="hub-page recruiter-candidate-page">
    <Link href="/recruiter" className="admin-back">← Back to hiring intelligence</Link>
    <RecruiterCandidateProfileView candidate={candidate} />
  </main>;
}
