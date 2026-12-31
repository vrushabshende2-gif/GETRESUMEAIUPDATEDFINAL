"use client";

import { useState, type FormEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";

import { Icon } from "@/components/icons";
import type { JobDescriptionFeedback } from "@/lib/ai/contracts";
import type { ApplicationStatus, RecruiterApplication, RecruiterDashboardData } from "@/lib/recruiting/service";

export function RecruiterDashboard({ initialData }: { initialData: RecruiterDashboardData }) {
  const router = useRouter();
  const [editingId, setEditingId] = useState("");
  const [changingJob, setChangingJob] = useState("");
  const [jobNotice, setJobNotice] = useState("");
  const editing = initialData.jobs.find((job) => job.id === editingId);
  const [showComposer, setShowComposer] = useState(initialData.jobs.length === 0);
  const [state, setState] = useState<"idle" | "submitting" | "error">("idle");
  const [applications, setApplications] = useState<RecruiterApplication[]>(initialData.applications);
  const [updatingApplicationId, setUpdatingApplicationId] = useState("");
  const [message, setMessage] = useState("");
  const [jobFeedback, setJobFeedback] = useState<JobDescriptionFeedback | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  async function postRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("submitting");
    setMessage("");
    const values = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/recruiter/jobs" + (editingId ? "/" + encodeURIComponent(editingId) : ""), {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: values.get("title"), company: values.get("company"), location: values.get("location"), employmentType: values.get("employmentType"), description: values.get("description") }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || "We could not publish this role.");
      setJobNotice(editingId ? "Job details saved." : "Role published.");
      setEditingId("");
      setShowComposer(false);
      setState("idle");
      router.refresh();
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "We could not publish this role.");
    }
  }

  async function changeJobStatus(jobId: string, status: "draft" | "closed" | "published") {
    setChangingJob(jobId);
    setJobNotice("");
    try {
      const response = await fetch("/api/recruiter/jobs/" + encodeURIComponent(jobId), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || "The job status could not be changed.");
      setJobNotice(status === "published" ? "Role published." : status === "closed" ? "Role closed." : "Role moved to drafts.");
      router.refresh();
    } catch (error) { setJobNotice(error instanceof Error ? error.message : "The job status could not be changed."); }
    finally { setChangingJob(""); }
  }

  async function changeApplicationStatus(applicationId: string, status: ApplicationStatus) {
    setUpdatingApplicationId(applicationId);
    setMessage("");
    try {
      const response = await fetch("/api/recruiter/applications/" + encodeURIComponent(applicationId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const payload = await response.json() as { error?: string; application?: { id: string; status: ApplicationStatus } };
      if (!response.ok || !payload.application) throw new Error(payload.error || "We could not update the pipeline.");
      setApplications((current) => current.map((application) => application.id === applicationId ? { ...application, status: payload.application?.status || application.status, updatedAt: new Date().toISOString() } : application));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not update the pipeline.");
    } finally {
      setUpdatingApplicationId("");
    }
  }

  async function waitForJobFeedback(traceId: string) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const response = await fetch("/api/ai/job-feedback/" + encodeURIComponent(traceId), { cache: "no-store" });
      const payload = await response.json() as { error?: string; generation?: { status?: "pending" | "complete" | "failed"; value?: JobDescriptionFeedback } };
      if (!response.ok || payload.generation?.status === "failed") throw new Error(payload.error || "We could not review this job description.");
      if (payload.generation?.status === "complete" && payload.generation.value) return payload.generation.value;
      setMessage("Job-description review is queued. Checking again shortly…");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2_000));
    }
    throw new Error("Job-description review is still queued. Try again after the background worker has run.");
  }

  async function reviewJobDescription(event: MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    if (!form) return;
    const description = new FormData(form).get("description");
    if (typeof description !== "string" || description.trim().length < 80) { setMessage("Add at least 80 characters before requesting job-description feedback."); return; }
    setFeedbackBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/ai/job-feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description }) });
      const payload = await response.json() as { error?: string; feedback?: JobDescriptionFeedback; generation?: { traceId?: string; status?: "pending" | "complete" | "failed" } };
      const feedback = payload.feedback || (response.status === 202 && payload.generation?.traceId ? await waitForJobFeedback(payload.generation.traceId) : null);
      if ((!response.ok && response.status !== 202) || !feedback) throw new Error(payload.error || "We could not review this job description.");
      setJobFeedback(feedback);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not review this job description.");
    } finally {
      setFeedbackBusy(false);
    }
  }

  return (
    <section className="hub-page recruiter-page">
      <header className="hub-header">
        <div><p className="hub-eyebrow">{initialData.organizationName} · Hiring intelligence</p><h1>See the evidence<br />behind the <em>match.</em></h1><p>Candidate ranking uses only discoverable profiles, role requirements, and confirmed resume evidence. Contact details remain private.</p></div>
        <button className="button" onClick={() => { setEditingId(""); setMessage(""); setJobFeedback(null); setShowComposer((visible) => Boolean(editingId) || !visible); }}><Icon name="plus" size={17} /> {showComposer ? "Close composer" : "Post a role"}</button>
      </header>

      {showComposer ? <form key={editingId || "new"} className="recruiter-compose" onSubmit={postRole}>
        <div className="recruiter-compose__heading"><div><p className="hub-eyebrow">New role</p><h2>{editing ? "Edit job details" : "Publish a role"}</h2></div><span>Visible in public browsing when published</span></div>
        <div className="recruiter-compose__fields"><label>Role title<input defaultValue={editing?.title} name="title" minLength={3} maxLength={120} placeholder="Senior Product Manager, Growth" required /></label><label>Company<input defaultValue={editing?.company} name="company" minLength={2} maxLength={120} placeholder="Juniper" required /></label><label>Location<input defaultValue={editing?.location} name="location" minLength={2} maxLength={120} placeholder="Bengaluru · Hybrid" required /></label><label>Employment<select name="employmentType" defaultValue={editing?.employment_type || "Full-time"}><option>Full-time</option><option>Part-time</option><option>Contract</option></select></label></div>
        <label className="recruiter-compose__description">Job description<textarea defaultValue={editing?.description} name="description" minLength={80} maxLength={12000} rows={7} placeholder="Describe the outcomes, essential skills, and working context. This text powers transparent role matching." required /></label>
        <div className="recruiter-compose__actions"><span>At least 80 characters. Avoid sensitive or discriminatory requirements.</span><div><button type="button" className="recruiter-feedback-button" disabled={feedbackBusy} onClick={reviewJobDescription}>{feedbackBusy ? "Reviewing…" : "Review language"}</button><button className="button" disabled={state === "submitting"}>{state === "submitting" ? "Saving…" : editing ? "Save changes" : "Publish role"} <Icon name="arrow-right" size={16} /></button></div></div>
        {jobFeedback ? <section className="job-feedback"><p>AI job-description review</p><b>{jobFeedback.summary}</b><div><span><strong>Clear already</strong>{jobFeedback.strengths.map((item) => <small key={item}>{item}</small>)}</span><span><strong>Consider improving</strong>{jobFeedback.improvements.map((item) => <small key={item}>{item}</small>)}</span>{jobFeedback.requirementsToClarify.length ? <span><strong>Clarify</strong>{jobFeedback.requirementsToClarify.map((item) => <small key={item}>{item}</small>)}</span> : null}</div></section> : null}
        {message ? <p className="recruiter-compose__error">{message}</p> : null}
      </form> : null}

      {jobNotice ? <p role="status">{jobNotice}</p> : null}
      {initialData.jobs.length ? <section aria-label="Manage jobs"><h2>Your job postings</h2><ul className="application-records">{initialData.jobs.map((job) => <li key={job.id}><h3>{job.title}</h3><p>{job.company} · {job.status}</p><div className="studio-review-actions"><button type="button" className="button button--subtle" onClick={() => { setEditingId(job.id); setMessage(""); setJobFeedback(null); setShowComposer(true); }}>Edit</button>{job.status === "published" ? <><button type="button" className="button button--subtle" disabled={Boolean(changingJob)} onClick={() => void changeJobStatus(job.id, "draft")}>Unpublish</button><button type="button" className="button button--subtle" disabled={Boolean(changingJob)} onClick={() => void changeJobStatus(job.id, "closed")}>Close role</button></> : <button type="button" className="button button--subtle" disabled={Boolean(changingJob)} onClick={() => void changeJobStatus(job.id, "published")}>Publish</button>}</div></li>)}</ul></section> : null}
      <div className="recruiter-stats"><article><span>Open roles</span><b>{initialData.jobs.filter((job) => job.status === "published").length}</b><small>{initialData.jobs[0]?.title || "Post your first role"}</small></article><article><span>Qualified pool</span><b>{initialData.qualifiedPool}</b><small>Discoverable candidates only</small></article><article><span>Average evidence fit</span><b>{initialData.averageFit}<small>/100</small></b><i><i style={{ width: initialData.averageFit + "%" }} /></i></article><article><span>Most common gap</span><b>{initialData.commonGap}</b><small>Across this role’s candidate pool</small></article></div>
      {initialData.jobAnalytics.length ? <section className="job-analytics"><div className="job-analytics__head"><div><p className="hub-eyebrow">Per-role intelligence</p><h2>Pool quality and applicant funnel.</h2></div><span>Aggregate, de-identified fit signals</span></div><div className="job-analytics__rows">{initialData.jobAnalytics.map((analytics) => <article key={analytics.jobId}><div><b>{analytics.title}</b><small>{analytics.applicants} applicant{analytics.applicants === 1 ? "" : "s"} · {analytics.averageFit}% average fit</small></div><span>Common gap: <b>{analytics.commonGap}</b></span><div className="funnel-counts"><span>Submitted {analytics.funnel.submitted}</span><span>Review {analytics.funnel.reviewing}</span><span>Interview {analytics.funnel.interview}</span><span>Offer {analytics.funnel.offer}</span></div></article>)}</div></section> : null}
      <div className="recruiter-layout"><article className="candidate-rankings"><div className="candidate-rankings__head"><div><p className="hub-eyebrow">Ranked candidates</p><h2>{initialData.rankingJobTitle ? `Matches for ${initialData.rankingJobTitle}` : "Publish a role to see matches"}</h2></div></div>{!initialData.organizationVerified ? <p>Ask platform support to verify your organization before browsing candidates who opted in. You can still manage applications for your jobs.</p> : null}{initialData.candidates.length ? initialData.candidates.map((candidate, index) => <div className="candidate-row" key={candidate.id}><span className="candidate-rank">{String(index + 1).padStart(2, "0")}</span><span className={"candidate-avatar candidate-avatar--" + candidate.color}>{candidate.initials}</span><div><b>{candidate.name}</b><small>{candidate.role} · {candidate.semanticScore}% concept alignment</small><p><Icon name="check" size={14} /> {candidate.fit}</p>{candidate.verifiedSignals.length ? <p className="candidate-verified"><Icon name="shield" size={13} /> Verified: {candidate.verifiedSignals.join(", ")}</p> : null}</div><span className="candidate-score">{candidate.score}<small>fit</small></span><button type="button" aria-label={"Review " + candidate.name + "'s career evidence"} onClick={() => router.push("/recruiter/candidates/" + encodeURIComponent(candidate.id) + "?resume=" + encodeURIComponent(candidate.resumeId))}><Icon name="arrow-right" size={17} /></button></div>) : <div className="recruiter-empty"><Icon name="users" size={22} /><b>No discoverable profiles yet</b><p>Candidate profiles only appear after people opt in. Publish a role to start transparent scoring as the pool grows.</p></div>}</article><aside className="pool-intelligence"><p className="hub-eyebrow">Pool intelligence</p><h2>What your market<br />can <em>actually</em> supply.</h2><div className="pool-bar"><span>Discoverable</span><i><i style={{ width: Math.min(100, initialData.qualifiedPool * 10) + "%" }} /></i><b>{initialData.qualifiedPool}</b></div><div className="pool-bar"><span>Role coverage</span><i><i style={{ width: initialData.averageFit + "%" }} /></i><b>{initialData.averageFit}%</b></div><div className="pool-bar"><span>Open roles</span><i><i style={{ width: Math.min(100, initialData.jobs.length * 25) + "%" }} /></i><b>{initialData.jobs.length}</b></div><p className="pool-note"><Icon name="spark" size={15} /> {initialData.jobs.length ? "The fit score is an explanation aid, not a hiring decision. Review evidence in context." : "Publish a role with clear requirements to make the market view useful."}</p></aside></div>
      <section className="application-pipeline"><div className="application-pipeline__head"><div><p className="hub-eyebrow">Candidate-led applications</p><h2>Move candidates with context.</h2></div><span>{applications.length} active record{applications.length === 1 ? "" : "s"}</span></div>{applications.length ? <div className="application-pipeline__list">{applications.map((application) => <div className="application-pipeline__row" key={application.id}><div><b>{application.candidateName}</b><small>{application.candidateRole} · {application.jobTitle}</small></div><span>{application.revisionNumber ? "Resume v" + application.revisionNumber : "Frozen resume"}</span><time>{new Date(application.createdAt).toLocaleDateString()}</time><select value={application.status} disabled={updatingApplicationId === application.id} aria-label={"Pipeline status for " + application.candidateName} onChange={(event) => { void changeApplicationStatus(application.id, event.target.value as ApplicationStatus); }}>{(["submitted", "reviewing", "interview", "offer", "rejected", "withdrawn"] as const).map((status) => <option key={status} value={status}>{status}</option>)}</select></div>)}</div> : <div className="application-pipeline__empty"><Icon name="briefcase" size={18} /><span>Applications will appear here after candidates submit through a published role. Their submitted resume version stays frozen for review.</span></div>}</section>
    </section>
  );
}
