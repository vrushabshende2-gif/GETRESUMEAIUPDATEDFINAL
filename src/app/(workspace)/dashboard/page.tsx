import { redirect } from "next/navigation";

import { CandidateDashboard } from "@/components/candidate-dashboard";
import { currentSession } from "@/lib/auth/service";
import { getCandidateDashboard } from "@/lib/candidate-dashboard";

export default async function DashboardPage() {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  if (session.role === "admin") redirect("/admin");
  if (session.role === "recruiter") redirect("/recruiter");

  const data = await getCandidateDashboard(session);
  return <CandidateDashboard name={session.fullName} data={data} />;
}
