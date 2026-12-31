import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ResumeStudio } from "@/components/resume-studio";
import { currentSession } from "@/lib/auth/service";
import { getProfileContact, getResumeEditingState, getResumeWorkspace } from "@/lib/db/resumes";
import { getPublishedJob } from "@/lib/recruiting/service";

export const metadata: Metadata = { title: "Resume studio" };

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ job?: string; resume?: string; step?: string }> }) {
  const { job, resume: resumeId, step } = await searchParams;
  const user = await currentSession();
  if (!user) redirect("/sign-in?start=resume");
  const [workspace, profileContact] = await Promise.all([getResumeWorkspace(user), getProfileContact(user)]);
  const selected = workspace.resumes.find((item) => item.id === resumeId) ?? workspace.resumes.find((item) => item.id === workspace.activeResume.id);
  const jobId = typeof job === "string" ? job : selected?.targetJobId;
  const [editing, targetJob] = await Promise.all([
    getResumeEditingState(user, selected?.id ?? workspace.activeResume.id),
    jobId ? getPublishedJob(jobId) : Promise.resolve(null),
  ]);
  const freshTarget = typeof job === "string" && Boolean(targetJob) && (selected?.isMaster ?? true);
  return <ResumeStudio key={editing.resume.id + ":" + (job || "") + ":" + (step || "")} initialWorkspace={{ ...workspace, activeResume: editing.resume }} initialProfileContact={profileContact} initialEditing={editing} initialTargetJob={targetJob ?? undefined} useSelectedJob={freshTarget} startStep={step === "job" || job ? "job" : "resume"} />;
}
