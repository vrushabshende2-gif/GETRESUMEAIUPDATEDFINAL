import type { Metadata } from "next";

import { RecruiterDashboard } from "@/components/recruiter-dashboard";
import { RoleGuard } from "@/components/role-guard";
import { currentSession } from "@/lib/auth/service";
import { getRecruiterDashboard } from "@/lib/recruiting/service";

export const metadata: Metadata = { title: "Recruiter space" };

export default async function RecruiterPage() {
  const user = await currentSession();
  return !user || user.role === "candidate" ? <RoleGuard area="recruiter workspace" requiredRole="recruiter" /> : <RecruiterDashboard initialData={await getRecruiterDashboard(user)} />;
}
