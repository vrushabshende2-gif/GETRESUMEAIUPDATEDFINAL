"use client";

import Link from "next/link";
import { useState } from "react";

import { Icon } from "@/components/icons";
import type { PublicJob } from "@/lib/recruiting/service";

const accents = ["orange", "aqua", "yellow"];

function tags(description: string) {
  const words = description.match(/[A-Za-z][A-Za-z+#.-]{2,}/g) || [];
  return [...new Set(words.filter((word) => ["SQL", "product", "research", "design", "engineering", "analytics", "growth", "strategy", "customer"].includes(word.toLowerCase()) || word === "SQL"))].slice(0, 5);
}

function stableDate(value: string) {
  const date = new Date(value);
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0");
}

export function PublicJobBoard({ jobs }: { jobs: PublicJob[] }) {
  const [selectedId, setSelectedId] = useState(jobs[0]?.id || "");
  const selected = jobs.find((job) => job.id === selectedId) || jobs[0];
  if (!selected) return <section className="hub-page public-job-empty"><p className="hub-eyebrow">Open roles</p><h1>Good roles are<br /><em>on their way.</em></h1><p>Recruiters publish roles with clear requirements here. Build your evidence-led resume now, and return when a role catches your eye.</p><Link href="/studio" className="button">Build my resume <Icon name="arrow-right" size={17} /></Link></section>;
  return <section className="hub-page"><header className="hub-header"><div><p className="hub-eyebrow">Open roles</p><h1>Find a role worth<br /><em>being specific for.</em></h1><p>Review the working context and requirements before tailoring your resume around evidence you can support.</p></div><Link href="/studio" className="button button--subtle"><Icon name="magic" size={16} /> Tailor my resume</Link></header><div className="job-layout"><div className="job-list"><div className="job-list__head"><span>{jobs.length} open role{jobs.length === 1 ? "" : "s"}</span><span><Icon name="clock" size={14} /> Latest first</span></div>{jobs.map((job, index) => <button className={selected.id === job.id ? "job-card job-card--selected" : "job-card"} onClick={() => setSelectedId(job.id)} key={job.id}><span className={"job-logo job-logo--" + accents[index % accents.length]}>{job.company.slice(0, 1).toUpperCase()}</span><span className="job-card__body"><b>{job.title}</b><small>{job.company} · {job.location}</small><i><span>{job.employment_type}</span><span>{stableDate(job.created_at)}</span></i></span><Icon name="arrow-right" size={17} /></button>)}</div><article className="job-detail"><div className="job-detail__hero"><span className={"job-logo job-logo--" + accents[jobs.indexOf(selected) % accents.length]}>{selected.company.slice(0, 1).toUpperCase()}</span><div><p>{selected.company}</p><h2>{selected.title}</h2><span>{selected.location} <i>·</i> {selected.employment_type}</span></div><span className="public-job-status">Open</span></div><div className="job-detail__meta"><span><Icon name="briefcase" size={16} /> {selected.employment_type}</span><span><Icon name="clock" size={16} /> Published {stableDate(selected.created_at)}</span></div><div className="job-detail__action"><div><p>Before you apply</p><b>Tailor around real evidence</b><small>Use the role description to check coverage and strengthen clarity.</small></div><Link href="/studio" className="button"><Icon name="magic" size={17} /> Tailor resume</Link></div><section className="job-description"><h3>Role description</h3><p>{selected.description}</p><div>{tags(selected.description).map((tag) => <span key={tag}>{tag}</span>)}</div></section></article></div></section>;
}
