"use client";

import { useState } from "react";
import Link from "next/link";

import { Icon } from "@/components/icons";

const jobs = [
  { id: "juniper", title: "Senior Product Manager, Growth", company: "Juniper", location: "Bengaluru · Hybrid", type: "Full-time", score: 86, color: "orange", highlights: ["SQL and experimentation are explicit strengths", "You have onboarding evidence", "Strengthen stakeholder-management language"], salary: "₹32L – ₹45L", posted: "Posted 2 days ago" },
  { id: "orbit", title: "Product Manager, Core Experience", company: "Orbit Labs", location: "Remote · India", type: "Full-time", score: 79, color: "aqua", highlights: ["Strong customer research overlap", "Your B2B product background fits", "Add a system-design collaboration example"], salary: "₹28L – ₹40L", posted: "Posted 4 days ago" },
  { id: "morrow", title: "Product Lead, Activation", company: "Morrow Health", location: "Mumbai · Hybrid", type: "Full-time", score: 72, color: "yellow", highlights: ["Activation work is relevant", "Healthcare domain is adjacent", "Role asks for people management evidence"], salary: "₹30L – ₹42L", posted: "Posted yesterday" },
];

export function JobsBoard() {
  const [selectedId, setSelectedId] = useState(jobs[0].id);
  const selected = jobs.find((job) => job.id === selectedId) || jobs[0];
  return (
    <section className="hub-page">
      <header className="hub-header"><div><p className="hub-eyebrow">Your matching market</p><h1>Jobs that make <em>career sense.</em></h1><p>Explore role requirements before tailoring a resume around the evidence you already have.</p></div><Link href="/studio" className="button button--subtle"><Icon name="settings" size={16} /> Tune my match</Link></header>
      <div className="job-layout">
        <div className="job-list"><div className="job-list__head"><span>12 matching roles</span><button><Icon name="clock" size={15} /> Newest</button></div>{jobs.map((job) => <button className={selected.id === job.id ? "job-card job-card--selected" : "job-card"} onClick={() => setSelectedId(job.id)} key={job.id}><span className={"job-logo job-logo--" + job.color}>{job.company.slice(0, 1)}</span><span className="job-card__body"><b>{job.title}</b><small>{job.company} · {job.location}</small><i><span className="job-score">Fit {job.score}</span><span>{job.posted}</span></i></span><Icon name="arrow-right" size={17} /></button>)}</div>
        <article className="job-detail"><div className="job-detail__hero"><span className={"job-logo job-logo--" + selected.color}>{selected.company.slice(0, 1)}</span><div><p>{selected.company}</p><h2>{selected.title}</h2><span>{selected.location} <i>·</i> {selected.type}</span></div><button aria-label="Save role"><Icon name="spark" size={20} /></button></div><div className="job-detail__meta"><span><Icon name="target" size={16} /> {selected.score}% role fit</span><span><Icon name="briefcase" size={16} /> {selected.salary}</span><span><Icon name="clock" size={16} /> {selected.posted}</span></div><div className="job-detail__action"><div><p>Best resume to use</p><b>Master resume · 86 fit</b><small>Tailor it once before applying.</small></div><Link href="/studio" className="button"><Icon name="magic" size={17} /> Tailor resume</Link></div><section className="job-reasoning"><div className="job-reasoning__head"><div><p className="hub-eyebrow">Why this appears</p><h3>Fit, explained.</h3></div><span>{selected.score}<small>/100</small></span></div><div className="job-reasoning__list">{selected.highlights.map((item, index) => <div key={item} className={index === 2 ? "job-reason job-reason--improve" : "job-reason"}><Icon name={index === 2 ? "target" : "check"} size={17} /><span>{item}</span></div>)}</div></section><section className="job-description"><h3>Role snapshot</h3><p>Own activation and retention initiatives for a B2B SaaS product. Partner with design, engineering, data, and go-to-market to turn customer signals into measurable product improvements.</p><div><span>Product strategy</span><span>SQL</span><span>Experimentation</span><span>Onboarding</span></div></section></article>
      </div>
    </section>
  );
}
