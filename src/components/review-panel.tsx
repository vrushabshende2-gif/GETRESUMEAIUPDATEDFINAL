"use client";

import { useState } from "react";
import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { Icon } from "@/components/icons";
import type { ResumeDocument } from "@/lib/resume";

type Comment = { id: string; author_name: string; body: string; created_at: string };

function stableDate(value: string) {
  const date = new Date(value);
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0");
}

export function ReviewPanel({ token, resume, initialComments }: { token: string; resume: ResumeDocument; initialComments: Comment[] }) {
  const [comments, setComments] = useState(initialComments);
  const [authorName, setAuthorName] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function addComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/review/" + token + "/comments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authorName, body }) });
      const payload = await response.json() as { comment?: Comment; error?: string };
      if (!response.ok || !payload.comment) throw new Error(payload.error || "We could not add that comment.");
      setComments((items) => [...items, payload.comment as Comment]);
      setBody("");
      setMessage("Comment added.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We could not add that comment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="review-page">
      <header className="review-header"><Link href="/" className="review-brand"><BrandMark size={25} /><span>GetResume<span>AI</span></span></Link><div><span><Icon name="users" size={15} /> Shared review</span><button onClick={() => window.print()}><Icon name="download" size={15} /> Print</button></div></header>
      <section className="review-intro"><p>Shared by {resume.name}</p><h1>Help sharpen a<br /><em>real career story.</em></h1><span>Anyone with this link can view this version and its comments.</span></section>
      <div className="review-layout">
        <article className="review-resume"><header><div><h2>{resume.name}</h2><p>{resume.title}</p></div>{[resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.website].some(Boolean) ? <address>{[resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.website].filter(Boolean).map((value, index) => <div key={index}>{value}</div>)}</address> : null}</header><i /><section><h3>Profile</h3><p>{resume.summary}</p></section><section><h3>Experience</h3>{resume.experience.map((role) => <div key={role.id}><div className="review-role-head"><span><b>{role.role}</b><small>{role.company} · {role.location}</small></span><time>{role.dates}</time></div><ul>{role.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul></div>)}</section>{resume.projects.length ? <section><h3>Projects</h3>{resume.projects.map((project) => <div key={project.id}><b>{project.name}</b><p>{project.description}</p><ul>{project.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul></div>)}</section> : null}{resume.certifications.length ? <section><h3>Certifications</h3>{resume.certifications.map((item) => <p key={item.id}><b>{item.name}</b> {item.issuer} {item.date}</p>)}</section> : null}<section className="review-skills"><div><h3>Skills</h3><p>{resume.skills.join(" · ")}</p></div><div><h3>Education</h3>{resume.education.map((education) => <p key={education.school}><b>{education.degree}</b><br />{education.school}</p>)}</div></section></article>
        <aside className="review-comments"><div className="review-comments__head"><div><p>Comments</p><h2>Thoughtful notes only.</h2></div><span>{comments.length}</span></div><div className="comment-list">{comments.length ? comments.map((comment) => <article key={comment.id} className="comment"><span>{comment.author_name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><div><b>{comment.author_name}</b><small>{stableDate(comment.created_at)}</small><p>{comment.body}</p></div></article>) : <p className="no-comments">No notes yet. Start with the place where the story could be clearer.</p>}</div><form className="comment-form" onSubmit={addComment}><h3>Leave a comment</h3><input aria-label="Your name" value={authorName} onChange={(event) => setAuthorName(event.target.value)} placeholder="Your name" required /><textarea aria-label="Your comment" value={body} onChange={(event) => setBody(event.target.value)} placeholder="Be specific, kind, and useful." rows={4} required /><button className="button" disabled={busy}>{busy ? "Adding…" : "Add comment"} <Icon name="arrow-right" size={16} /></button>{message ? <p>{message}</p> : null}</form></aside>
      </div>
    </main>
  );
}
