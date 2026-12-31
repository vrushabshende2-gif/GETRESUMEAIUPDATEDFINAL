"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Icon } from "@/components/icons";
import { clearStudioRecovery } from "@/lib/studio-recovery";
import { CareerTimeline } from "@/components/career-timeline";
import type { SessionUser } from "@/lib/auth/service";
import type { CareerProfile, CareerProfileSnapshot } from "@/lib/db/resumes";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "GR";
}

function listFrom(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

export function SettingsPanel({ user, initialCareerProfile, initialCareerSnapshots }: { user: SessionUser; initialCareerProfile: CareerProfile; initialCareerSnapshots: CareerProfileSnapshot[] }) {
  const router = useRouter();
  const [discoverable, setDiscoverable] = useState(user.isDiscoverable);
  const [correctingName, setCorrectingName] = useState(false);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameMessage, setNameMessage] = useState("");
  const [deleteState, setDeleteState] = useState<"idle" | "confirm" | "busy" | "error">("idle");
  const [careerProfile, setCareerProfile] = useState(initialCareerProfile);
  const [careerSnapshots, setCareerSnapshots] = useState(initialCareerSnapshots);
  const [careerState, setCareerState] = useState<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = useState("");

  async function updateName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setNameBusy(true);
    setNameMessage("");
    try {
      const response = await fetch("/api/profile/name", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(values)) });
      const reply = await response.json() as { error?: string };
      if (!response.ok) throw new Error(reply.error || "Name correction failed.");
      setCorrectingName(false);
      setNameMessage("Name updated on your current resumes.");
      router.refresh();
    } catch (error) { setNameMessage(error instanceof Error ? error.message : "Name correction failed."); }
    finally { setNameBusy(false); }
  }

  async function exportData() {
    setMessage("");
    const response = await fetch("/api/privacy/export");
    if (!response.ok) { setMessage("We could not create your data export."); return; }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "getresume-data-export.json";
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Your data export has been downloaded.");
  }

  async function deleteAccount() {
    setDeleteState("busy");
    const response = await fetch("/api/privacy/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation: "DELETE MY ACCOUNT" }) });
    if (response.ok) {
      try { clearStudioRecovery(); } catch { /* Storage may be blocked. */ }
      router.push("/");
    }
    else { setDeleteState("error"); setMessage("We could not delete this account. Try again or contact support."); }
  }

  async function toggleDiscoverability() {
    const next = !discoverable;
    setDiscoverable(next);
    setMessage("");
    try {
      const response = await fetch("/api/profile/discoverability", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isDiscoverable: next }) });
      if (!response.ok) throw new Error();
      setMessage(next ? "Your profile can now appear in recruiter search." : "Your profile is now hidden from recruiter search.");
    } catch {
      setDiscoverable(!next);
      setMessage("We could not update recruiter visibility. Please try again.");
    }
  }

  async function saveCareerProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCareerState("saving");
    setMessage("");
    const values = new FormData(event.currentTarget);
    const profile: CareerProfile = {
      headline: String(values.get("headline") || "").trim(),
      strengths: listFrom(String(values.get("strengths") || "")),
      preferences: {
        roles: listFrom(String(values.get("roles") || "")),
        locations: listFrom(String(values.get("locations") || "")),
        workModes: (["remote", "hybrid", "onsite"] as const).filter((mode) => values.get(mode) === "on"),
      },
    };
    try {
      const response = await fetch("/api/career-profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile }) });
      const payload = await response.json() as { error?: string; profile?: CareerProfile; snapshots?: CareerProfileSnapshot[] };
      if (!response.ok || !payload.profile) throw new Error(payload.error || "We could not save your career profile.");
      setCareerProfile(payload.profile);
      if (payload.snapshots) setCareerSnapshots(payload.snapshots);
      setCareerState("idle");
      setMessage("Career preferences saved. They are only used to improve your private job feed.");
    } catch (error) {
      setCareerState("error");
      setMessage(error instanceof Error ? error.message : "We could not save your career profile.");
    }
  }

  return <section className="hub-page settings-page">
    <header className="hub-header"><div><p className="hub-eyebrow">Profile and privacy</p><h1>Your career data.<br /><em>Your call.</em></h1><p>Identity stays protected across resumes. You decide who can discover your work and what remains in your account.</p></div></header>
    <div className="settings-grid">
      {user.role === "candidate" ? <CareerTimeline snapshots={careerSnapshots} /> : null}
      <article className="settings-card"><p className="hub-eyebrow">Verified identity</p><h2>Identity lock</h2><div className="locked-identity"><span>{initials(user.fullName)}</span><div><b>{user.fullName}</b><small>{user.email}</small></div><Icon name="shield" size={19} /></div><p>Your name and email are sourced from your verified account, so every resume is tied to the same real identity.</p>{user.role === "candidate" ? <><button type="button" className="settings-text-button" onClick={() => setCorrectingName((value) => !value)}>{correctingName ? "Cancel" : "Correct my name"}</button>{correctingName ? <form className="settings-name-form" onSubmit={updateName}><label>Full name<input name="name" defaultValue={user.fullName} minLength={2} maxLength={100} required /></label><label>Current password<input name="password" type="password" autoComplete="current-password" required /></label><p>Updates your current resumes. Copies you already shared or submitted retain their original name.</p><button className="button" disabled={nameBusy}>Save corrected name</button></form> : null}<p role="status">{nameMessage}</p></> : null}</article>
      {user.role === "candidate" ? <article className="settings-card"><p className="hub-eyebrow">Marketplace privacy</p><h2>Recruiter visibility</h2><div className="setting-toggle"><div><b>Show my resume to verified organizations</b><small>Verified recruiters can see your name and relevant resume evidence. Your contact card stays hidden.</small></div><button className={discoverable ? "toggle toggle--on" : "toggle"} aria-label="Show my resume to verified organizations" onClick={() => { void toggleDiscoverability(); }} aria-pressed={discoverable}><span /></button></div><p className="settings-card__foot">You can turn this off at any time. Existing applications are unaffected.</p><Link className="settings-text-button" href="/settings/recruiter-preview">Preview what recruiters can see</Link></article> : <article className="settings-card"><p className="hub-eyebrow">Recruiter access</p><h2>Organization isolation</h2><p>Your hiring workspace is isolated from other organizations. Candidate contact details stay private until candidates choose to share them.</p></article>}
      {user.role === "candidate" ? <form className="settings-card settings-card--wide career-profile-card" onSubmit={saveCareerProfile}><p className="hub-eyebrow">Private career profile</p><h2>Tell the feed what matters.</h2><p>These preferences guide your own role recommendations. They are not displayed on your public resume or sent to recruiters.</p><div className="career-profile-fields"><label>Career headline<input name="headline" maxLength={240} value={careerProfile.headline} onChange={(event) => setCareerProfile((current) => ({ ...current, headline: event.target.value }))} placeholder="Product leader focused on B2B growth" /></label><label>Confirmed strengths<input name="strengths" defaultValue={careerProfile.strengths.join(", ")} placeholder="SQL, research, experimentation" /></label><label>Preferred roles<input name="roles" defaultValue={careerProfile.preferences.roles.join(", ")} placeholder="Product manager, growth lead" /></label><label>Preferred locations<input name="locations" defaultValue={careerProfile.preferences.locations.join(", ")} placeholder="Bengaluru, Remote India" /></label></div><fieldset className="career-profile-modes"><legend>Working style</legend>{(["remote", "hybrid", "onsite"] as const).map((mode) => <label key={mode}><input name={mode} type="checkbox" defaultChecked={careerProfile.preferences.workModes.includes(mode)} /> {mode}</label>)}</fieldset><button className="button button--subtle" disabled={careerState === "saving"}>{careerState === "saving" ? "Saving…" : "Save career preferences"}</button></form> : null}
      <article className="settings-card settings-card--wide"><p className="hub-eyebrow">Your data rights</p><h2>Take a copy or leave cleanly.</h2><p>Get a machine-readable export of the career data in your account, or permanently delete it. Aggregate analytics no longer identify you.</p><div className="settings-card__actions"><button className="button button--subtle" onClick={() => { void exportData(); }}><Icon name="download" size={16} /> Export my data</button>{deleteState === "confirm" || deleteState === "busy" ? <button className="danger-button" onClick={() => { void deleteAccount(); }} disabled={deleteState === "busy"}>{deleteState === "busy" ? "Deleting…" : "Confirm permanent deletion"}</button> : <button className="settings-text-button settings-text-button--danger" onClick={() => setDeleteState("confirm")}>Delete my account <Icon name="arrow-right" size={15} /></button>}</div>{message ? <p className={deleteState === "error" || careerState === "error" ? "settings-message settings-message--error" : "settings-message"}>{message}</p> : null}</article>
    </div>
  </section>;
}
