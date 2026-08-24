import type { Metadata } from "next";

import { ResumeStudio } from "@/components/resume-studio";
import { currentSession } from "@/lib/auth/service";
import { getProfileContact, getResumeForUser, getResumeWorkspace } from "@/lib/db/resumes";
import { getPublishedJob } from "@/lib/recruiting/service";

export const metadata: Metadata = { title: "Resume studio" };

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ job?: string; resume?: string }> }) {
  const user = await currentSession();
  if (!user) return null;
  const { job, resume: resumeId } = await searchParams;
  const targetJob = typeof job === "string" ? getPublishedJob(job) : null;
  const workspace = getResumeWorkspace(user);
  const selectedResume = typeof resumeId === "string" && workspace.resumes.some((item) => item.id === resumeId)
    ? getResumeForUser(user, resumeId)
    : workspace.activeResume;
  return <ResumeStudio initialWorkspace={{ ...workspace, activeResume: selectedResume }} initialProfileContact={getProfileContact(user)} initialTargetJob={targetJob ? { id: targetJob.id, title: targetJob.title, description: targetJob.description } : undefined} />;
}
