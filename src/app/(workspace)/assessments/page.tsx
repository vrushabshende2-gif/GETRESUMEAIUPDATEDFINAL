import type { Metadata } from "next";

import { AssessmentHub } from "@/components/assessment-hub";
import { currentSession } from "@/lib/auth/service";
import { assessmentAttemptsFor } from "@/lib/assessments/service";

export const metadata: Metadata = { title: "Skill signals" };

export default async function AssessmentsPage() {
  const user = await currentSession();
  return <AssessmentHub initialAttempts={user ? await assessmentAttemptsFor(user) : []} />;
}
