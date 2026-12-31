"use client";

import Link from "next/link";
import { useState } from "react";

import { Icon } from "@/components/icons";
import type { ResumeSummary } from "@/lib/db/resumes";
import type { ResumeDocument } from "@/lib/resume";
import type { CandidateJobMatch } from "@/lib/recruiting/service";

const accents = ["orange", "aqua", "yellow"];

export function CandidateJobBoard({ initialJobs, resumes }: { initialJobs: CandidateJobMatch[]; resumes: ResumeSummary[] }) {
  const [jobs, setJobs] = useState(initialJobs);
  const [selectedId, setSelectedId] = useState(initialJobs[0]?.id || "");
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [resumeId, setResumeId] = useState("");
  const [preview, setPreview] = useState<{ resume: ResumeDocument; updatedAt: string } | null>(null);
  const selected = jobs.find((job) => job.id === selectedId) || jobs[0];
  if (!selected) return <section className="hub-page public-job-empty"><p className="hub-eyebrow">Your matching market</p><h1>No open roles<br /><em>just yet.</em></h1><p>Build a strong master resume now. As recruiters publish roles, this feed will rank the evidence you already have.</p><Link href="/studio?step=job" className="button">Tailor to an external job <Icon name="arrow-right" size={17} /></Link></section>;

  async function openPreview(id: string) {
    setResumeId(id);
    setPreview(null);
    setNotice("");
    if (!id) return;
    setApplying(true);
    try {
      const response = await fetch("/api/resumes/" + encodeURIComponent(id), { cache: "no-store" });
      if (!response.ok) throw new Error("The selected resume could not be opened.");
      setPreview(await response.json());
    } catch { setNotice("The selected resume could not be opened. Choose it again to retry."); }
    finally { setApplying(false); }
  }

  async function applyToSelected() {
    if (!preview || preview.resume.id !== resumeId) return;
    setApplying(true);
    setNotice("");
    try {
      const response = await fetch("/api/applications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: selected.id, resumeId, expectedUpdatedAt: preview.updatedAt }) });
      const payload = await response.json() as { error?: string; application?: { status: CandidateJobMatch["applicationStatus"] } };
      if (!response.ok || !payload.application) throw new Error(payload.error || "We could not submit your application.");
      setJobs((current) => current.map((job) => job.id === selected.id ? { ...job, applicationStatus: payload.application?.status || "submitted" } : job));
      setChoosing(false);
      setNotice("Application submitted with the resume version you selected.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not submit your application.");
    } finally {
      setApplying(false);
    }
  }

  const studioHref = "/studio?job=" + encodeURIComponent(selected.id);
  return <section className="hub-page">
    <header className="hub-header"><div><p className="hub-eyebrow">Your matching market</p><h1>Jobs that make<br /><em>career sense.</em></h1><p>Fit blends ATS evidence, explainable concept-level alignment, and verified skill signals. It is a guide, not a hiring decision.</p></div><Link href="/applications" className="button button--subtle">My applications</Link></header>
    <div className="job-layout"><div className="job-list"><div className="job-list__head"><span>{jobs.length} open role{jobs.length === 1 ? "" : "s"}</span><span><Icon name="target" size={14} /> Evidence fit</span></div>{jobs.map((job, index) => <button className={selected.id === job.id ? "job-card job-card--selected" : "job-card"} disabled={applying} onClick={() => { setSelectedId(job.id); setChoosing(false); setNotice(""); setPreview(null); setResumeId(""); }} key={job.id}><span className={"job-logo job-logo--" + accents[index % accents.length]}>{job.company.slice(0, 1).toUpperCase()}</span><span className="job-card__body"><b>{job.title}</b><small>{job.company} · {job.location}</small><i><span className="job-score">Fit {job.score}</span><span>{job.applicationStatus ? "Applied" : job.employment_type}</span></i></span><Icon name="arrow-right" size={17} /></button>)}</div><article className="job-detail"><div className="job-detail__hero"><span className={"job-logo job-logo--" + accents[jobs.indexOf(selected) % accents.length]}>{selected.company.slice(0, 1).toUpperCase()}</span><div><p>{selected.company}</p><h2>{selected.title}</h2><span>{selected.location} <i>·</i> {selected.employment_type}</span></div><span className="public-job-status">{selected.applicationStatus || "Open"}</span></div><div className="job-detail__meta"><span><Icon name="target" size={16} /> {selected.score}% evidence fit</span><span><Icon name="scan" size={16} /> {selected.semanticScore}% concept alignment</span><span><Icon name="briefcase" size={16} /> {selected.employment_type}</span></div><div className="job-detail__action"><div><p>Best next step</p><b>{selected.applicationStatus ? "Application received" : "Tailor before you apply"}</b><small>{selected.applicationStatus ? "Your application holds the exact resume revision that was submitted." : "Create a tailored version; your master resume stays intact."}</small></div>{selected.applicationStatus ? <span className="candidate-application-status">{selected.applicationStatus}</span> : <div className="job-detail__buttons"><Link href={studioHref} className="button"><Icon name="magic" size={17} /> Tailor</Link><button className="button button--apply" onClick={() => setChoosing((value) => !value)} disabled={applying}>{choosing ? "Cancel" : "Choose resume"}</button></div>}</div>{choosing ? <section className="application-picker">
      <h3>Choose the resume to send</h3>
      <label>Saved resume<select value={resumeId} disabled={applying} onChange={(event) => void openPreview(event.target.value)}><option value="">Choose a version</option>{resumes.map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.revisionNumber}</option>)}</select></label>
      {preview ? <div><h4>{preview.resume.title}</h4><p>{preview.resume.summary || "No summary added."}</p><p>{preview.resume.skills.join(" · ")}</p><Link href={`/studio?resume=${encodeURIComponent(resumeId)}`}>Open full resume</Link><p>The recruiter will receive this saved version.</p><button className="button" disabled={applying} onClick={() => void applyToSelected()}>{applying ? "Submitting…" : "Confirm application"}</button></div> : null}
      </section> : null}<section className="job-reasoning"><div className="job-reasoning__head"><div><p className="hub-eyebrow">Why this appears</p><h3>Fit, explained.</h3></div><span>{selected.score}<small>/100</small></span></div><div className="job-reasoning__list">{selected.strengths.map((item) => <div key={item} className="job-reason"><Icon name="check" size={17} /><span>{item}</span></div>)}{selected.gaps.map((item) => <div key={item} className="job-reason job-reason--improve"><Icon name="target" size={17} /><span>{item}</span></div>)}</div>{selected.verifiedSignals.length ? <p className="verified-match-signals"><Icon name="shield" size={15} /> Verified signals: {selected.verifiedSignals.join(" · ")}</p> : null}</section><section className="job-description"><h3>Role description</h3><p>{selected.description}</p></section>{notice ? <p className="candidate-job-notice">{notice}</p> : null}</article></div>
  </section>;
}
