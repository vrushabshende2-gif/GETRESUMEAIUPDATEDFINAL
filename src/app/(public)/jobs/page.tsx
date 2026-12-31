import type { Metadata } from "next";
import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { CandidateJobBoard } from "@/components/candidate-job-board";
import { Icon } from "@/components/icons";
import { PublicJobBoard } from "@/components/public-job-board";
import { getResumeWorkspace } from "@/lib/db/resumes";
import { currentSession } from "@/lib/auth/service";
import { getCandidateJobFeed, getPublicJobs } from "@/lib/recruiting/service";

export const metadata: Metadata = { title: "Browse jobs" };
export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const user = await currentSession();
  if (user?.role === "candidate") {
    const feed = await getCandidateJobFeed(user);
    const { resumes } = await getResumeWorkspace(user);
    return <main className="public-hub"><CandidateJobBoard initialJobs={feed.jobs} resumes={resumes} /></main>;
  }
  const jobs = await getPublicJobs();
  return (
    <main className="public-hub">
      <nav className="marketing-nav" aria-label="Primary navigation">
        <Link href="/" className="brand-link" aria-label="GetResume AI home"><BrandMark /><span>GetResume<span className="brand-accent">AI</span></span></Link>
        <div className="marketing-nav__links"><Link href="/">How it works</Link><Link href="/jobs">Browse jobs</Link></div>
        <div className="marketing-nav__actions"><Link className="text-link" href="/sign-in">Sign in</Link><Link className="button button--small" href="/studio">Build my resume <Icon name="arrow-up-right" size={15} /></Link></div>
      </nav>
      <PublicJobBoard jobs={jobs} />
    </main>
  );
}
