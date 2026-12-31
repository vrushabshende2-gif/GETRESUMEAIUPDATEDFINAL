"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { analyzeResume } from "@/lib/ats";
import type { CareerStrategy, GeneratedResumeDraft, InterviewAnswerFeedback, InterviewPrep } from "@/lib/ai/contracts";
import type { AtsScoreHistoryEntry } from "@/lib/ats-history";
import type { ProfileContact, ResumeRevision, ResumeSummary, ResumeWorkspace } from "@/lib/db/resumes";
import { defaultResumeSectionOrder, type ResumeDocument, type ResumeSectionId } from "@/lib/resume";
import { addressSuggestions, courseSuggestions, phoneCountries, skillSuggestions, universitySuggestions } from "@/lib/resume-suggestions";
import type { ResumeTarget } from "@/lib/resume-target";
import { clearDraftBackup, readDraftBackup, writeDraftBackup } from "@/lib/studio-recovery";
import { ReviewShareDialog } from "@/components/review-share-dialog";
import { recommendResumeTemplate, resumeTemplates } from "@/lib/resume-templates";
import { hasMinimumJobDescription, jobDescriptionLineCount, jobDescriptionRequirement, minimumJobDescriptionLines } from "@/lib/job-description";

type StudioTab = "resume" | "job";
type StudioView = "editor" | "preview" | "review";
type EditingState = { resume: ResumeDocument; target: ResumeTarget; updatedAt: string };

function draftSnapshot(resume: ResumeDocument, target: ResumeTarget) { return JSON.stringify({ resume, target }); }

class GenerationEnded extends Error {}

async function generationFingerprint(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function rememberOpenResume(resumeId: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("resume", resumeId);
  url.searchParams.delete("job");
  window.history.replaceState(null, "", url.pathname + url.search);
}
type BranchResponse = { resume: ResumeDocument; summary: ResumeSummary };
type AssistantProposal = { traceId: string; message: string; changes: string[]; base: string };

const sectionLabels: Record<ResumeSectionId, string> = {
  summary: "Profile",
  experience: "Experience",
  projects: "Projects",
  skills: "Skills",
  education: "Education",
  certifications: "Certifications",
};

function tailoredName(jobDescription: string) {
  const role = jobDescription.split("\n").map((line) => line.trim()).find(Boolean)?.replace(/[^a-z0-9 +&/-]/gi, "").slice(0, 52);
  return role ? "Tailored — " + role : "Tailored resume";
}

function clientId(prefix: string) {
  return prefix + "-" + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
}

function withProfileContact(resume: ResumeDocument, contact: ProfileContact): ResumeDocument {
  return {
    ...resume,
    phone: contact.phoneNationalNumber ? contact.phoneCountryCode + " " + contact.phoneNationalNumber : "",
    location: contact.address,
    linkedin: contact.linkedin,
    github: contact.github,
    website: contact.website,
  };
}

export function ResumeStudio({ initialWorkspace, initialProfileContact, initialEditing, initialTargetJob, useSelectedJob, startStep }: { initialWorkspace: ResumeWorkspace; initialProfileContact: ProfileContact; initialEditing: EditingState & { hasSavedTarget: boolean }; initialTargetJob?: ResumeTarget & { id: string }; useSelectedJob: boolean; startStep: StudioTab }) {
  const initialTarget = initialTargetJob && (useSelectedJob || !initialEditing.hasSavedTarget)
    ? { title: initialTargetJob.title, company: initialTargetJob.company, description: initialTargetJob.description }
    : initialEditing.target;
  const [resume, setResume] = useState(initialWorkspace.activeResume);
  const [resumes, setResumes] = useState<ResumeSummary[]>(initialWorkspace.resumes);
  const [activeResumeId, setActiveResumeId] = useState(initialWorkspace.activeResume.id);
  const [target, setTarget] = useState(initialTarget);
  const jobDescription = target.description;
  const [tab, setTab] = useState<StudioTab>(startStep);
  const [view, setView] = useState<StudioView>("editor");
  const [pdfPreview, setPdfPreview] = useState<{ url: string; filename: string } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editorStep, setEditorStep] = useState<"details" | "experience">("details");
  const [undoRemoval, setUndoRemoval] = useState<(() => void) | null>(null);
  const [educationKeys, setEducationKeys] = useState<string[]>([]);
  const [openingVersion, setOpeningVersion] = useState(false);
  const [draftBase, setDraftBase] = useState("");
  const [pendingGeneration, setPendingGeneration] = useState<{ traceId: string; base: string } | null>(null);
  const [savingState, setSavingState] = useState("Saved to your account");
  const [savingError, setSavingError] = useState("");
  const [conflict, setConflict] = useState<EditingState | null>(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [saveFollowup, setSaveFollowup] = useState(0);
  const [sessionTab] = useState(() => clientId("tab"));
  const saveTail = useRef<Promise<unknown>>(Promise.resolve());
  const savedVersion = useRef(initialEditing.updatedAt);
  const recoveredTab = useRef<string | null>(null);
  const [aiState, setAiState] = useState<"idle" | "loading" | "error" | "complete">("idle");
  const [aiConsent, setAiConsent] = useState(false);
  const [notice, setNotice] = useState("");
  const [revisions, setRevisions] = useState<ResumeRevision[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<GeneratedResumeDraft | null>(null);
  const [acceptSummary, setAcceptSummary] = useState(true);
  const [acceptedBulletIds, setAcceptedBulletIds] = useState<string[]>([]);
  const [expandedExperienceId, setExpandedExperienceId] = useState<string | null>(null);
  const [newSkill, setNewSkill] = useState("");
  const [draggedSection, setDraggedSection] = useState<ResumeSectionId | null>(null);
  const [scoreHistory, setScoreHistory] = useState<AtsScoreHistoryEntry[]>([]);
  const [careerStrategy, setCareerStrategy] = useState<CareerStrategy | null>(null);
  const [interviewPrep, setInterviewPrep] = useState<InterviewPrep | null>(null);
  const [practiceAnswers, setPracticeAnswers] = useState<Record<number, string>>({});
  const [answerFeedback, setAnswerFeedback] = useState<Record<number, InterviewAnswerFeedback>>({});
  const [answerFeedbackLoading, setAnswerFeedbackLoading] = useState<number | null>(null);
  const [profileContact, setProfileContact] = useState<ProfileContact>(initialProfileContact);
  const [profileState, setProfileState] = useState<"idle" | "saving">("idle");
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantState, setAssistantState] = useState<"idle" | "loading" | "applying">("idle");
  const [assistantProposal, setAssistantProposal] = useState<AssistantProposal | null>(null);
  const savedSnapshot = useRef(draftSnapshot(initialEditing.resume, initialEditing.target));
  const latestDraft = useRef({ resume, target });
  const conflictPending = useRef(false);
  useEffect(() => { latestDraft.current = { resume, target }; }, [resume, target]);
  const report = useMemo(() => analyzeResume(resume, jobDescription), [resume, jobDescription]);
  const activeResume = useMemo(() => resumes.find((item) => item.id === activeResumeId), [activeResumeId, resumes]);
  const targetJobId = activeResume?.targetJobId || (activeResume?.isMaster && initialTargetJob && target.title === initialTargetJob.title && target.company === initialTargetJob.company ? initialTargetJob.id : "");
  const resumeSnapshot = useMemo(() => draftSnapshot(resume, target), [resume, target]);
  const scoreDelta = scoreHistory[0] ? report.overall - scoreHistory[0].overall : 0;
  const hasTarget = hasMinimumJobDescription(jobDescription);
  const studioBusy = !recoveryReady || aiState === "loading" || assistantState === "applying" || profileState === "saving" || openingVersion;
  const jobDescriptionLines = jobDescriptionLineCount(jobDescription);
  const templateRecommendation = recommendResumeTemplate(resume, jobDescription, report);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = JSON.parse(window.localStorage.getItem("getresume:generation:" + activeResumeId) ?? "null") as { traceId?: unknown; base?: unknown; expires?: number } | null;
        setPendingGeneration(stored && typeof stored.traceId === "string" && typeof stored.base === "string" && (stored.expires ?? 0) > Date.now() ? { traceId: stored.traceId, base: stored.base } : null);
      } catch { setPendingGeneration(null); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeResumeId]);

  const loadRevisions = useCallback(async (resumeId: string) => {
    try {
      const response = await fetch("/api/resumes/" + encodeURIComponent(resumeId) + "/revisions", { cache: "no-store" });
      const payload = await response.json() as { revisions?: ResumeRevision[] };
      if (response.ok && payload.revisions) setRevisions(payload.revisions);
    } catch {
      // Version history is additive; edits remain available if this request is interrupted.
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => { void loadRevisions(activeResumeId); }, 0);
    return () => window.clearTimeout(timeout);
  }, [activeResumeId, loadRevisions]);

  useEffect(() => {
    let current = true;
    const timeout = window.setTimeout(() => {
      void fetch("/api/resumes/" + encodeURIComponent(activeResumeId) + "/ats-history", { cache: "no-store" })
        .then(async (response) => ({ response, payload: await response.json() as { entries?: AtsScoreHistoryEntry[] } }))
        .then(({ response, payload }) => { if (current && response.ok && payload.entries) setScoreHistory(payload.entries); })
        .catch(() => undefined);
    }, 0);
    return () => { current = false; window.clearTimeout(timeout); };
  }, [activeResumeId]);

  const openEditingState = useCallback((saved: EditingState, initialTargetOverride = saved.target) => {
    savedVersion.current = saved.updatedAt;
    savedSnapshot.current = draftSnapshot(saved.resume, saved.target);
    conflictPending.current = false;
    recoveredTab.current = null;
    setConflict(null);
    setSavingError("");
    setUndoRemoval(null);
    setEducationKeys([]);
    setSavingState("Saved to your account");
    const backup = readDraftBackup(saved.resume);
    if (backup && draftSnapshot(backup.resume, backup.target) !== savedSnapshot.current) {
      recoveredTab.current = backup.tab;
      setResume(backup.resume);
      setTarget(backup.target);
      setSavingState("Recovered from this device");
      conflictPending.current = true;
      setConflict(saved);
    } else {
      if (backup) clearDraftBackup(saved.resume.id, backup.tab);
      setResume(saved.resume);
      setTarget(initialTargetOverride);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      openEditingState(initialEditing, initialTarget);
      setRecoveryReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
    // These props belong to this keyed studio instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEditingState]);

  const saveDraft = useCallback(() => {
    const task = saveTail.current.then(async () => {
      const snapshot = latestDraft.current;
      const resumeId = snapshot.resume.id;
      const fingerprint = draftSnapshot(snapshot.resume, snapshot.target);
      if (conflictPending.current) return false;
      if (savedSnapshot.current === fingerprint) return true;
      setSavingState("Saving…");
      setSavingError("");
      try {
        const url = "/api/resumes/" + encodeURIComponent(resumeId);
        const response = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...snapshot, expectedUpdatedAt: savedVersion.current }),
        });
        const payload = await response.json() as { error?: string; updatedAt?: string; revisionCreated?: boolean };
        if (response.status === 409) {
          conflictPending.current = true;
          try {
            const newer = await fetch(url, { cache: "no-store" });
            if (newer.ok) setConflict(await newer.json() as EditingState);
            else conflictPending.current = false;
          } catch { conflictPending.current = false; }
        }
        if (!response.ok || !payload.updatedAt) throw new Error(payload.error || "We couldn't save this draft.");
        savedVersion.current = payload.updatedAt;
        savedSnapshot.current = fingerprint;
        const current = latestDraft.current;
        const clean = draftSnapshot(current.resume, current.target) === fingerprint;
        if (clean) {
          clearDraftBackup(resumeId, sessionTab);
          if (recoveredTab.current) clearDraftBackup(resumeId, recoveredTab.current);
        } else {
          try { writeDraftBackup(current.resume, current.target, savedVersion.current, sessionTab); } catch { /* The server already saved the earlier edit. */ }
        }
        setResumes((items) => items.map((item) => item.id === resumeId ? { ...item, updatedAt: payload.updatedAt!, revisionNumber: item.revisionNumber + Number(Boolean(payload.revisionCreated)) } : item));
        if (payload.revisionCreated) void loadRevisions(resumeId);
        setSavingState(clean ? "Saved to your account" : "Unsaved edits");
        if (!clean) setSaveFollowup((value) => value + 1);
        return clean;
      } catch (error) {
        let backedUp = false;
        try {
          const current = latestDraft.current;
          writeDraftBackup(current.resume, current.target, savedVersion.current, sessionTab);
          backedUp = true;
        } catch { /* The status must distinguish unavailable local storage. */ }
        setSavingState(backedUp ? "Saved on this device only" : "Changes not saved");
        setSavingError(error instanceof Error ? error.message : "We couldn't save your draft.");
        return false;
      }
    });
    saveTail.current = task;
    return task;
  }, [loadRevisions, sessionTab]);

  useEffect(() => {
    if (!recoveryReady) return;
    if (resumeSnapshot === savedSnapshot.current) {
      clearDraftBackup(resume.id, sessionTab);
      return;
    }
    try { writeDraftBackup(resume, target, savedVersion.current, sessionTab); } catch { /* Server save can still proceed. */ }
    if (conflictPending.current || profileState === "saving" || openingVersion) return;
    const timer = window.setTimeout(() => { void saveDraft(); }, 650);
    return () => window.clearTimeout(timer);
  }, [openingVersion, profileState, recoveryReady, resume, resumeSnapshot, saveDraft, saveFollowup, sessionTab, target]);

  async function requireSavedDraft() {
    if (!(await saveDraft())) {
      setNotice("Save your current edits before continuing.");
      return false;
    }
    return true;
  }

  function resolveConflict(keepMine: boolean) {
    if (!conflict) return;
    clearDraftBackup(resume.id, sessionTab);
    if (recoveredTab.current) clearDraftBackup(resume.id, recoveredTab.current);
    if (keepMine) {
      try { writeDraftBackup(resume, target, conflict.updatedAt, sessionTab); } catch { /* The server save can still proceed. */ }
      savedVersion.current = conflict.updatedAt;
      savedSnapshot.current = draftSnapshot(conflict.resume, conflict.target);
      conflictPending.current = false;
      setConflict(null);
      void saveDraft();
    } else {
      openEditingState(conflict);
    }
  }

  useEffect(() => {
    if (!hasMinimumJobDescription(jobDescription)) return;
    const timeout = window.setTimeout(() => {
      void fetch("/api/resumes/" + encodeURIComponent(activeResumeId) + "/ats-history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobDescription }),
      }).then(async (response) => ({ response, payload: await response.json() as { entry?: AtsScoreHistoryEntry } }))
        .then(({ response, payload }) => {
          if (!response.ok || !payload.entry) return;
          setScoreHistory((current) => [payload.entry!, ...current.filter((entry) => entry.id !== payload.entry!.id)].slice(0, 24));
        }).catch(() => undefined);
    }, 1800);
    return () => window.clearTimeout(timeout);
  }, [activeResumeId, jobDescription, resumeSnapshot]);

  function removeEntry(field: "experience" | "projects" | "education" | "certifications" | "skills", index: number) {
    const removed = resume[field][index];
    const keys = resume.education.map((_, i) => educationKeys[i] ?? String(i));
    setResume((current) => ({ ...current, [field]: current[field].filter((_, i) => i !== index) }));
    if (field === "education") setEducationKeys(keys.filter((_, i) => i !== index));
    setUndoRemoval(() => () => {
      setResume((current) => ({ ...current, [field]: [...current[field].slice(0, index), removed, ...current[field].slice(index)] }));
      if (field === "education") setEducationKeys((current) => [...current.slice(0, index), keys[index], ...current.slice(index)]);
      setUndoRemoval(null);
    });
  }

  function removeBullet(section: "experience" | "projects", entryId: string, bulletId: string) {
    const item = resume[section].find((entry) => entry.id === entryId);
    const index = item?.bullets.findIndex((bullet) => bullet.id === bulletId) ?? -1;
    if (!item || index < 0) return;
    const removed = item.bullets[index];
    setResume((current) => ({ ...current, [section]: current[section].map((entry) => entry.id === entryId ? { ...entry, bullets: entry.bullets.filter((bullet) => bullet.id !== bulletId) } : entry) }));
    setUndoRemoval(() => () => {
      setResume((current) => ({ ...current, [section]: current[section].map((entry) => entry.id === entryId ? { ...entry, bullets: [...entry.bullets.slice(0, index), removed, ...entry.bullets.slice(index)] } : entry) }));
      setUndoRemoval(null);
    });
  }

  function updateSummary(value: string) {
    setResume((current) => ({ ...current, summary: value }));
    setSavingState("Unsaved edits");
  }

  function addExperience() {
    const id = clientId("experience");
    setResume((current) => ({
      ...current,
      experience: [...current.experience, { id, company: "", role: "", dates: "", location: "", bullets: [] }],
    }));
    setExpandedExperienceId(id);
    setSavingState("Unsaved edits");
  }

  function addProject() {
    const id = clientId("project");
    setResume((current) => ({
      ...current,
      projects: [...current.projects, { id, name: "", dates: "", link: "", description: "", bullets: [] }],
    }));
    setSavingState("Unsaved edits");
  }

  function updateProject(projectId: string, field: "name" | "dates" | "link" | "description", value: string) {
    setResume((current) => ({ ...current, projects: current.projects.map((project) => project.id === projectId ? { ...project, [field]: value } : project) }));
    setSavingState("Unsaved edits");
  }

  function updateProjectBullet(projectId: string, bulletId: string, text: string) {
    setResume((current) => ({ ...current, projects: current.projects.map((project) => project.id === projectId ? { ...project, bullets: project.bullets.map((bullet) => bullet.id === bulletId ? { ...bullet, text } : bullet) } : project) }));
    setSavingState("Unsaved edits");
  }

  function addProjectBullet(projectId: string) {
    setResume((current) => ({ ...current, projects: current.projects.map((project) => project.id === projectId ? { ...project, bullets: [...project.bullets, { id: clientId("project-bullet"), text: "", evidenceIds: [] }] } : project) }));
    setSavingState("Unsaved edits");
  }

  function addEducation() {
    setEducationKeys([...resume.education.map((_, index) => educationKeys[index] ?? String(index)), clientId("education")]);
    setResume((current) => ({ ...current, education: [...current.education, { school: "", degree: "", dates: "" }] }));
    setSavingState("Unsaved edits");
  }

  function updateEducation(index: number, field: "school" | "degree" | "dates", value: string) {
    setResume((current) => ({ ...current, education: current.education.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item) }));
    setSavingState("Unsaved edits");
  }

  function addCertification() {
    setResume((current) => ({ ...current, certifications: [...current.certifications, { id: clientId("certification"), name: "", issuer: "", date: "", credentialId: "", url: "" }] }));
    setSavingState("Unsaved edits");
  }

  function updateCertification(certificationId: string, field: "name" | "issuer" | "date" | "credentialId" | "url", value: string) {
    setResume((current) => ({ ...current, certifications: current.certifications.map((certification) => certification.id === certificationId ? { ...certification, [field]: value } : certification) }));
    setSavingState("Unsaved edits");
  }

  function moveSection(section: ResumeSectionId, direction: -1 | 1) {
    setResume((current) => {
      const order = current.sectionOrder?.length ? [...current.sectionOrder] : [...defaultResumeSectionOrder];
      const index = order.indexOf(section);
      const nextIndex = index + direction;
      if (index === -1 || nextIndex < 0 || nextIndex >= order.length) return current;
      [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
      return { ...current, sectionOrder: order };
    });
    setSavingState("Unsaved edits");
  }

  function moveSectionTo(section: ResumeSectionId, target: ResumeSectionId) {
    if (section === target) return;
    setResume((current) => {
      const order = current.sectionOrder?.length ? [...current.sectionOrder] : [...defaultResumeSectionOrder];
      const from = order.indexOf(section);
      const to = order.indexOf(target);
      if (from === -1 || to === -1) return current;
      order.splice(from, 1);
      order.splice(to, 0, section);
      return { ...current, sectionOrder: order };
    });
    setSavingState("Unsaved edits");
  }

  function updateExperience(experienceId: string, field: "company" | "role" | "dates" | "location", value: string) {
    setResume((current) => ({ ...current, experience: current.experience.map((experience) => experience.id === experienceId ? { ...experience, [field]: value } : experience) }));
    setSavingState("Unsaved edits");
  }

  function updateBullet(experienceId: string, bulletId: string, text: string) {
    setResume((current) => ({ ...current, experience: current.experience.map((experience) => experience.id === experienceId ? { ...experience, bullets: experience.bullets.map((bullet) => bullet.id === bulletId ? { ...bullet, text } : bullet) } : experience) }));
    setSavingState("Unsaved edits");
  }

  function addBullet(experienceId: string) {
    setResume((current) => ({ ...current, experience: current.experience.map((experience) => experience.id === experienceId ? { ...experience, bullets: [...experience.bullets, { id: clientId("bullet"), text: "", evidenceIds: [] }] } : experience) }));
    setSavingState("Unsaved edits");
  }

  function addSkill() {
    const skill = newSkill.trim();
    if (skill.length < 2 || skill.length > 80) { setNotice("Enter a confirmed skill between 2 and 80 characters."); return; }
    if (resume.skills.some((item) => item.toLowerCase() === skill.toLowerCase())) { setNotice("That skill is already on this resume."); return; }
    setResume((current) => ({ ...current, skills: [...current.skills, skill] }));
    setNewSkill("");
    setSavingState("Unsaved edits");
  }

  async function saveProfileContact() {
    setProfileState("saving");
    setNotice("");
    try {
      if (!(await requireSavedDraft())) return;
      const response = await fetch("/api/profile/contact", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact: profileContact }) });
      const payload = await response.json() as { error?: string; contact?: ProfileContact; synchronizedResumes?: number };
      if (!response.ok || !payload.contact) throw new Error(payload.error || "We could not save your protected contact details.");
      setProfileContact(payload.contact);
      const current = latestDraft.current;
      const editingResponse = await fetch("/api/resumes/" + encodeURIComponent(current.resume.id), { cache: "no-store" });
      if (!editingResponse.ok) throw new Error("Contact details were saved. Reopen the resume to load them.");
      const editing = await editingResponse.json() as EditingState;
      savedVersion.current = editing.updatedAt;
      savedSnapshot.current = draftSnapshot(editing.resume, editing.target);
      setResume((currentResume) => withProfileContact(currentResume, payload.contact!));
      setSavingState("Contact details saved");
      setNotice("Verified contact details saved and synchronized to " + String(payload.synchronizedResumes || 0) + " active resume version" + (payload.synchronizedResumes === 1 ? "." : "s."));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not save your protected contact details.");
    } finally {
      setProfileState("idle");
    }
  }

  async function waitForAssistantProposal(traceId: string) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const response = await fetch("/api/ai/resume-assistant/" + encodeURIComponent(traceId), { cache: "no-store" });
      const payload = await response.json() as { error?: string; generation?: { status?: "pending" | "complete" | "failed"; assistant?: { message: string; changes: string[] } } };
      if (!response.ok || payload.generation?.status === "failed") throw new Error(payload.error || "The assistant could not prepare a resume proposal.");
      if (payload.generation?.status === "complete" && payload.generation.assistant) return payload.generation.assistant;
      setNotice("The assistant proposal is queued from your confirmed evidence. Checking again shortly…");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2_000));
    }
    throw new Error("The assistant proposal is still queued. Keep this studio open or try again after the background worker has run.");
  }

  async function askResumeAssistant() {
    if (!aiConsent) { setAssistantState("idle"); setNotice("Confirm the Gemini privacy note before asking the assistant."); return; }
    const message = assistantQuestion.trim();
    if (message.length < 3) { setNotice("Ask the assistant what you want to change in your resume."); return; }
    setAssistantState("loading");
    setNotice("");
    try {
      if (!(await requireSavedDraft())) return;
      const base = draftSnapshot(latestDraft.current.resume, latestDraft.current.target);
      const response = await fetch("/api/ai/resume-assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resumeId: activeResumeId, jobDescription, message }) });
      const payload = await response.json() as { error?: string; assistant?: { message: string; changes: string[] }; generation?: { traceId?: string; status?: "pending" | "complete" | "failed" } };
      const traceId = payload.generation?.traceId;
      const assistant = payload.assistant || (response.status === 202 && traceId ? await waitForAssistantProposal(traceId) : null);
      if ((!response.ok && response.status !== 202) || !assistant || !traceId) throw new Error(payload.error || "The assistant could not prepare a resume proposal.");
      setAssistantProposal({ traceId, message: assistant.message, changes: assistant.changes, base });
      setAssistantQuestion("");
      setNotice("The assistant prepared a proposal. Review it, then apply it when you are ready.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The assistant could not prepare a resume proposal.");
    } finally {
      setAssistantState("idle");
    }
  }

  async function applyAssistantProposal() {
    if (!assistantProposal) return;
    setAssistantState("applying");
    try {
      if (assistantProposal.base !== draftSnapshot(latestDraft.current.resume, latestDraft.current.target)) {
        setNotice("Your resume or target changed. Ask the assistant for a new proposal before applying.");
        return;
      }
      if (!(await requireSavedDraft())) return;
      const response = await fetch("/api/ai/resume-assistant/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resumeId: activeResumeId, traceId: assistantProposal.traceId, expectedUpdatedAt: savedVersion.current }) });
      const payload = await response.json() as { error?: string; resume?: ResumeDocument; updatedAt?: string; revisionCreated?: boolean };
      if (!response.ok || !payload.resume) throw new Error(payload.error || "The assistant proposal could not be applied.");
      const updated = payload.resume;
      savedVersion.current = payload.updatedAt ?? savedVersion.current;
      savedSnapshot.current = draftSnapshot(updated, latestDraft.current.target);
      setResume(updated);
      if (payload.revisionCreated) {
        setResumes((current) => current.map((item) => item.id === activeResumeId ? { ...item, updatedAt: payload.updatedAt || item.updatedAt, revisionNumber: item.revisionNumber + 1 } : item));
        void loadRevisions(activeResumeId);
      }
      setAssistantProposal(null);
      setSavingState("Saved just now");
      setNotice("Assistant changes were applied as a new version. Your protected identity remained unchanged.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The assistant proposal could not be applied.");
    } finally {
      setAssistantState("idle");
    }
  }

  async function selectResume(resumeId: string) {
    if (resumeId === activeResumeId || studioBusy || assistantState !== "idle") return;
    setOpeningVersion(true);
    try {
      if (!(await requireSavedDraft())) return;
      const response = await fetch("/api/resumes/" + encodeURIComponent(resumeId), { cache: "no-store" });
      const payload = await response.json() as EditingState & { error?: string };
      if (!response.ok || !payload.resume) throw new Error(payload.error || "That resume could not be opened.");
      if (!(await requireSavedDraft())) return;
      setActiveResumeId(resumeId);
      rememberOpenResume(resumeId);
      openEditingState(payload);
      setPendingDraft(null);
      setAssistantProposal(null);
      setScoreHistory([]);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That resume could not be opened.");
    } finally { setOpeningVersion(false); }
  }

  async function createTailoredBranch() {
    setOpeningVersion(true);
    try {
      if (!(await requireSavedDraft())) throw new Error("Save your resume before creating a tailored copy.");
      setSavingState("Creating tailored version…");
      const response = await fetch("/api/resumes/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: target.title.trim() ? [target.title.trim(), target.company.trim()].filter(Boolean).join(" · ").slice(0, 100) : tailoredName(jobDescription), parentResumeId: activeResumeId, targetJobId: targetJobId || null, target, expectedUpdatedAt: savedVersion.current }),
      });
      const payload = await response.json() as BranchResponse & { error?: string };
      if (!response.ok || !payload.resume || !payload.summary) throw new Error(payload.error || "We could not create a tailored version.");
      setResumes((current) => [payload.summary, ...current]);
      if (!(await requireSavedDraft())) throw new Error("The copy was created. Save this draft before switching to it.");
      setActiveResumeId(payload.resume.id);
      rememberOpenResume(payload.resume.id);
      openEditingState({ resume: payload.resume, target, updatedAt: payload.summary.updatedAt });
      setPendingDraft(null);
      setAssistantProposal(null);
      setScoreHistory([]);
      setNotice("A separate tailored version is ready. Your source resume remains unchanged.");
      return payload.resume;
    } catch (error) {
      setSavingState("Unsaved edits");
      throw error instanceof Error ? error : new Error("We could not create a tailored version.");
    } finally { setOpeningVersion(false); }
  }

  async function syncCoreFactsToMaster() {
    if (activeResume?.isMaster) return;
    if (!(await requireSavedDraft())) return;
    setSavingState("Syncing core facts…");
    try {
      const response = await fetch("/api/resumes/" + encodeURIComponent(activeResumeId) + "/sync-master", { method: "POST" });
      const payload = await response.json() as { error?: string; resume?: ResumeDocument; masterResumeId?: string; updatedAt?: string; revisionCreated?: boolean };
      if (!response.ok || !payload.resume || !payload.masterResumeId) throw new Error(payload.error || "We could not sync core facts to your master resume.");
      if (payload.revisionCreated) {
        setResumes((current) => current.map((item) => item.id === payload.masterResumeId ? {
          ...item,
          updatedAt: payload.updatedAt || item.updatedAt,
          revisionNumber: item.revisionNumber + 1,
        } : item));
      }
      setSavingState("Saved just now");
      setNotice("Skills, experience, projects, education, and certifications were synced to your master. Your master title and target-specific summary were kept unchanged.");
    } catch (error) {
      setSavingState("Unsaved edits");
      setNotice(error instanceof Error ? error.message : "We could not sync core facts to your master resume.");
    }
  }

  async function prepareReviewShare() {
    if (!(await requireSavedDraft())) throw new Error("Save this resume before creating a review link.");
    return savedVersion.current;
  }

  async function waitForResumeGeneration(traceId: string) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const response = await fetch("/api/ai/generations/" + encodeURIComponent(traceId), { cache: "no-store" });
      const payload = await response.json() as { error?: string; generation?: { status?: "pending" | "complete" | "failed"; resume?: GeneratedResumeDraft } };
      if (response.status === 404 || response.status === 502 || payload.generation?.status === "failed") throw new GenerationEnded(payload.error || "We could not generate a tailored draft.");
      if (!response.ok) throw new Error(payload.error || "We couldn't check the draft. Try checking again.");
      if (payload.generation?.status === "complete" && payload.generation.resume) return payload.generation.resume;
      setNotice("Tailoring is queued and will stay separate from your source resume. Checking again shortly…");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2_000));
    }
    throw new Error("Tailoring is still queued. You can come back and check this same draft.");
  }

  async function waitForInterviewPreparation(traceId: string) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const response = await fetch("/api/ai/interview-prep/" + encodeURIComponent(traceId), { cache: "no-store" });
      const payload = await response.json() as { error?: string; generation?: { status?: "pending" | "complete" | "failed"; value?: InterviewPrep } };
      if (!response.ok || payload.generation?.status === "failed") throw new Error(payload.error || "We could not prepare interview questions.");
      if (payload.generation?.status === "complete" && payload.generation.value) return payload.generation.value;
      setNotice("Interview practice is queued from your confirmed evidence. Checking again shortly…");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2_000));
    }
    throw new Error("Interview practice is still queued. Keep this studio open or try again after the background worker has run.");
  }

  async function waitForCareerStrategy(traceId: string) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const response = await fetch("/api/ai/career-strategy/" + encodeURIComponent(traceId), { cache: "no-store" });
      const payload = await response.json() as { error?: string; generation?: { status?: "pending" | "complete" | "failed"; value?: CareerStrategy } };
      if (!response.ok || payload.generation?.status === "failed") throw new Error(payload.error || "We could not create a career strategy.");
      if (payload.generation?.status === "complete" && payload.generation.value) return payload.generation.value;
      setNotice("Career positioning is queued from your confirmed evidence. Checking again shortly…");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2_000));
    }
    throw new Error("Career positioning is still queued. Keep this studio open or try again after the background worker has run.");
  }

  function clearGeneration(resumeId: string) {
    try { window.localStorage.removeItem("getresume:generation:" + resumeId); } catch {}
    setPendingGeneration(null);
  }

  function showGeneratedDraft(draft: GeneratedResumeDraft, base: string) {
    setDraftBase(base);
    setPendingDraft(draft);
    setAcceptSummary(true);
    setAcceptedBulletIds(draft.bullets.map((bullet) => bullet.id));
    setAiState("complete");
    setNotice("Suggestions are ready to review. Nothing is applied until you choose it.");
  }

  async function resumeGenerationCheck() {
    if (!pendingGeneration) return;
    const status = pendingGeneration;
    const id = activeResumeId;
    if (status.base !== await generationFingerprint(draftSnapshot(latestDraft.current.resume, latestDraft.current.target))) {
      setNotice("This resume changed since the draft was requested. Dismiss the old request before generating a new draft.");
      return;
    }
    setAiState("loading");
    try {
      const base = draftSnapshot(latestDraft.current.resume, latestDraft.current.target);
      const draft = await waitForResumeGeneration(status.traceId);
      showGeneratedDraft(draft, base);
    } catch (error) {
      if (error instanceof GenerationEnded) clearGeneration(id);
      setAiState("error");
      setNotice(error instanceof Error ? error.message : "We couldn't check the draft.");
    }
  }

  async function generateTailoredDraft() {
    if (!hasMinimumJobDescription(jobDescription)) {
      setAiState("error");
      setNotice(jobDescriptionRequirement);
      setTab("job");
      return;
    }
    if (!aiConsent) {
      setAiState("error");
      setNotice("Confirm the AI privacy note before generating a draft.");
      return;
    }
    setAiState("loading");
    setNotice("");
    try {
      if (!(await requireSavedDraft())) return;
      const targetResume = activeResume?.isMaster ? await createTailoredBranch() : latestDraft.current.resume;
      setView("review");
      const base = draftSnapshot(targetResume, target);
      const response = await fetch("/api/ai/generate-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeId: targetResume.id, jobDescription }),
      });
      const payload = await response.json() as { error?: string; resume?: GeneratedResumeDraft; generation?: { traceId?: string; status?: "pending" | "complete" | "failed" } };
      let generatedDraft = payload.resume;
      if (response.status === 202 && payload.generation?.traceId) {
        const queued = { traceId: payload.generation.traceId, base: await generationFingerprint(base) };
        try { window.localStorage.setItem("getresume:generation:" + targetResume.id, JSON.stringify({ ...queued, expires: Date.now() + 86_400_000 })); } catch {}
        setPendingGeneration(queued);
        try { generatedDraft = await waitForResumeGeneration(queued.traceId); }
        catch (error) { if (error instanceof GenerationEnded) clearGeneration(targetResume.id); throw error; }
      }
      if (!response.ok && response.status !== 202 || !generatedDraft) throw new Error(payload.error || "We could not generate a tailored draft.");
      showGeneratedDraft(generatedDraft, base);
    } catch (error) {
      setAiState("error");
      setNotice(error instanceof Error ? error.message : "We could not generate a tailored draft.");
    } finally {
      setAiState((state) => state === "loading" ? "idle" : state);
    }
  }

  async function generateCareerStrategy() {
    if (!hasMinimumJobDescription(jobDescription)) { setAiState("error"); setNotice(jobDescriptionRequirement); setTab("job"); return; }
    if (!aiConsent) { setAiState("error"); setNotice("Confirm the AI privacy note before generating a career strategy."); return; }
    if (!(await requireSavedDraft())) return;
    setAiState("loading");
    setNotice("");
    try {
      const response = await fetch("/api/ai/career-strategy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resumeId: activeResumeId, jobDescription }) });
      const payload = await response.json() as { error?: string; strategy?: CareerStrategy; generation?: { traceId?: string; status?: "pending" | "complete" | "failed" } };
      const strategy = payload.strategy || (response.status === 202 && payload.generation?.traceId ? await waitForCareerStrategy(payload.generation.traceId) : null);
      if ((!response.ok && response.status !== 202) || !strategy) throw new Error(payload.error || "We could not create a career strategy.");
      setCareerStrategy(strategy);
      setAiState("complete");
      setNotice("Your positioning strategy is ready. It is guidance only; no resume content was changed.");
    } catch (error) {
      setAiState("error");
      setNotice(error instanceof Error ? error.message : "We could not create a career strategy.");
    }
  }

  async function generateInterviewPreparation() {
    if (!hasMinimumJobDescription(jobDescription)) { setAiState("error"); setNotice(jobDescriptionRequirement); setTab("job"); return; }
    if (!aiConsent) { setAiState("error"); setNotice("Confirm the AI privacy note before generating interview preparation."); return; }
    if (!(await requireSavedDraft())) return;
    setAiState("loading");
    setNotice("");
    try {
      const response = await fetch("/api/ai/interview-prep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resumeId: activeResumeId, jobDescription }) });
      const payload = await response.json() as { error?: string; prep?: InterviewPrep; generation?: { traceId?: string; status?: "pending" | "complete" | "failed" } };
      const prep = payload.prep || (response.status === 202 && payload.generation?.traceId ? await waitForInterviewPreparation(payload.generation.traceId) : null);
      if ((!response.ok && response.status !== 202) || !prep) throw new Error(payload.error || "We could not prepare interview questions.");
      setInterviewPrep(prep);
      setAiState("complete");
      setNotice("Interview practice is ready. Use only the evidence you can explain truthfully.");
    } catch (error) {
      setAiState("error");
      setNotice(error instanceof Error ? error.message : "We could not prepare interview questions.");
    }
  }

  async function reviewPracticeAnswer(index: number, question: string) {
    const answer = practiceAnswers[index]?.trim() || "";
    if (answer.length < 40) {
      setAiState("error");
      setNotice("Write at least 40 characters before requesting answer feedback.");
      return;
    }
    if (!aiConsent) {
      setAiState("error");
      setNotice("Confirm the AI privacy note before requesting answer feedback.");
      return;
    }
    setAnswerFeedbackLoading(index);
    setNotice("");
    try {
      const response = await fetch("/api/ai/interview-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeId: activeResumeId, jobDescription, question, answer }),
      });
      const payload = await response.json() as { error?: string; feedback?: InterviewAnswerFeedback };
      if (!response.ok || !payload.feedback) throw new Error(payload.error || "We could not review that practice answer.");
      setAnswerFeedback((current) => ({ ...current, [index]: payload.feedback! }));
      setAiState("complete");
      setNotice("Practice feedback is ready. Verify every detail before using it in a real interview.");
    } catch (error) {
      setAiState("error");
      setNotice(error instanceof Error ? error.message : "We could not review that practice answer.");
    } finally {
      setAnswerFeedbackLoading(null);
    }
  }

  function applyAcceptedSuggestions() {
    if (!pendingDraft) return;
    if (draftBase !== draftSnapshot(latestDraft.current.resume, latestDraft.current.target)) {
      setNotice("The resume or target changed after generation. Request a draft for the current version before applying.");
      return;
    }
    if (!acceptSummary && acceptedBulletIds.length === 0) {
      setNotice("Choose at least one suggestion to apply, or discard this draft.");
      return;
    }
    setResume((current) => ({
      ...current,
      summary: acceptSummary ? pendingDraft.summary : current.summary,
      experience: current.experience.map((experience) => ({
        ...experience,
        bullets: experience.bullets.map((bullet) => ({
          ...bullet,
          text: acceptedBulletIds.includes(bullet.id) ? pendingDraft.bullets.find((item) => item.id === bullet.id)?.text || bullet.text : bullet.text,
        })),
      })),
    }));
    setPendingDraft(null);
    setSavingState("Unsaved edits");
    clearGeneration(activeResumeId);
    setNotice("Selected AI suggestions applied. They will be saved as a new version after review.");
  }

  function toggleBullet(id: string) {
    setAcceptedBulletIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function restoreVersion(revisionId: string) {
    setOpeningVersion(true);
    try {
      if (!(await requireSavedDraft())) return;
      const response = await fetch("/api/resumes/" + encodeURIComponent(activeResumeId) + "/revisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revisionId, expectedUpdatedAt: savedVersion.current }),
      });
      const payload = await response.json() as { error?: string; resume?: ResumeDocument; updatedAt?: string };
      if (!response.ok || !payload.resume) throw new Error(payload.error || "That version could not be restored.");
      const updated = payload.resume;
      savedVersion.current = payload.updatedAt ?? savedVersion.current;
      savedSnapshot.current = draftSnapshot(updated, latestDraft.current.target);
      setResume(updated);
      setResumes((current) => current.map((item) => item.id === activeResumeId ? {
        ...item,
        updatedAt: payload.updatedAt || item.updatedAt,
        revisionNumber: item.revisionNumber + 1,
      } : item));
      setPendingDraft(null);
      setSavingState("Saved just now");
      setNotice("A new version was created from the selected history entry. Nothing was deleted.");
      void loadRevisions(activeResumeId);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That version could not be restored.");
    } finally { setOpeningVersion(false); }
  }

  async function exportResume(preview = false) {
    const current = latestDraft.current.resume;
    if ((!current.title.trim() || current.title === "Your professional title" || current.experience.some((item) => !item.role.trim() || !item.company.trim()) || current.projects.some((item) => !item.name.trim()) || current.education.some((item) => !item.school.trim() || !item.degree.trim())) && !preview && !window.confirm("This resume has unfinished fields. Download it anyway?")) return;
    if (!(await requireSavedDraft())) return;
    const confirmed = latestDraft.current;
    setNotice("");
    setSavingState("Preparing PDF…");
    try {
      const response = await fetch("/api/resumes/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resume: confirmed.resume, expectedUpdatedAt: savedVersion.current }) });
      if (!response.ok) {
        const payload = await response.json() as { error?: string };
        throw new Error(payload.error || "We could not export your resume.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const filename = [confirmed.resume.name, confirmed.target.title, "resume"].filter(Boolean).join("-").replace(/[^\p{L}\p{N}]+/gu, "-");
      if (preview) {
        setPdfPreview((prior) => {
          if (prior) URL.revokeObjectURL(prior.url);
          return { url, filename: filename + ".pdf" };
        });
      } else {
        link.download = filename + ".pdf";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      setSavingState(draftSnapshot(latestDraft.current.resume, latestDraft.current.target) === savedSnapshot.current ? "Saved to your account" : "Unsaved edits");
      setNotice(preview ? "Previewing the exported PDF." : "Your PDF is ready.");
    } catch (error) {
      setSavingState("Unsaved edits");
      setNotice(error instanceof Error ? error.message : "We could not export your resume.");
    }
  }

  async function submitTargetApplication() {
    if (!targetJobId || activeResume?.isMaster) return;
    if (!(await requireSavedDraft())) return;
    if (!window.confirm("Submit this saved resume version for the selected job?")) return;
    setNotice("");
    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: targetJobId, resumeId: activeResumeId, expectedUpdatedAt: savedVersion.current }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || "We could not submit your application.");
      setNotice("Application submitted with this frozen tailored resume version.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not submit your application.");
    }
  }

  function previewSection(section: ResumeSectionId) {
    const needsEvidence = hasTarget && view === "review" && report.missing.length > 0 && (section === "summary" || section === "experience" || section === "projects" || section === "skills");
    const needsStructure = view === "review" && ((section === "education" && report.parser.warnings.some((warning) => warning.code === "education-empty")) || (section === "summary" && report.parser.warnings.some((warning) => warning.code === "profile-empty")));
    const className = needsEvidence || needsStructure ? "resume-paper__section resume-paper__section--attention" : "resume-paper__section";
    const flag = needsEvidence ? <span className="resume-paper__ats-flag">ATS: strengthen evidence here</span> : needsStructure ? <span className="resume-paper__ats-flag">ATS: complete this section</span> : null;
    if (section === "summary") return <section key={section} className={className}><h3>Profile</h3>{flag}<p>{resume.summary}</p></section>;
    if (section === "experience") return <section key={section} className={className}><h3>Experience</h3>{flag}{resume.experience.map((role, index) => <div key={role.id} className="resume-role"><div className="resume-role__header"><div><h4>{role.role}</h4><p>{role.company} <span>·</span> {role.location}</p></div><time>{role.dates}</time></div><ul>{role.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul></div>)}</section>;
    if (section === "projects") return resume.projects.length ? <section key={section} className={className}><h3>Projects</h3>{flag}{resume.projects.map((project, index) => <div key={project.id} className="resume-role"><div className="resume-role__header"><div><h4>{project.name}</h4><p>{project.description}{project.link ? <> <span>·</span> {project.link}</> : null}</p></div><time>{project.dates}</time></div>{project.bullets.length ? <ul>{project.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul> : null}</div>)}</section> : null;
    if (section === "skills") return <section key={section} className={className}><h3>Skills</h3>{flag}<p>{resume.skills.join(" · ")}</p></section>;
    if (section === "education") return <section key={section} className={className}><h3>Education</h3>{flag}{resume.education.map((item, index) => <p key={`${item.school}-${index}`}><b>{item.degree}</b><br />{item.school} · {item.dates}</p>)}</section>;
    return resume.certifications.length ? <section key={section} className={className}><h3>Certifications</h3>{resume.certifications.map((certification) => <p key={certification.id}><b>{certification.name}</b><br />{certification.issuer}{certification.date ? ` · ${certification.date}` : ""}{certification.credentialId ? ` · ${certification.credentialId}` : ""}</p>)}</section> : null;
  }

  return (
    <section className="studio-page">
      <header className="workspace-header">
        <div>
          <p className="workspace-header__eyebrow">Resume studio <span>•</span> {activeResume?.isMaster ? "Master version" : "Tailored version"}</p>
          <h1>Resume <em>builder</em></h1>
        </div>
        <div className="workspace-header__actions">
          <span role="status" className={savingState === "Saved to your account" ? "save-state" : "save-state save-state--pending"}><i /> {savingState}</span>
          <button className="button button--subtle" disabled={studioBusy} onClick={() => { void saveDraft(); }}>{savingError ? "Retry save" : "Save draft"}</button>
          <button className="button button--subtle" disabled={studioBusy} onClick={() => { setShareOpen(true); }}><Icon name="users" size={16} /> Share</button>
          {targetJobId && !activeResume?.isMaster ? <button className="button button--subtle" onClick={() => { void submitTargetApplication(); }}><Icon name="briefcase" size={16} /> Apply</button> : null}
          <button className="button" disabled={studioBusy} onClick={() => { void exportResume(); }}><Icon name="download" size={17} /> Export PDF</button>
        </div>
      </header>

      {savingError ? <p className="studio-message" role="alert">{savingError}</p> : null}
      {conflict ? <section className="studio-message" aria-label="Saved version conflict"><p>Review the edits shown here, then choose whether to save them or use the version in your account.</p><button type="button" className="version-button" onClick={() => resolveConflict(true)}>Keep the edits shown here</button> <button type="button" className="version-button" onClick={() => resolveConflict(false)}>Use the account version</button></section> : null}
      {notice ? <p className="studio-message" role="status">{notice}</p> : null}
      {pdfPreview ? <section className="pdf-export-preview" aria-label="Exported PDF preview"><div className="studio-review-actions"><h2>Exported PDF</h2><a className="button" href={pdfPreview.url} download={pdfPreview.filename}>Download this PDF</a><a className="button button--subtle" href={pdfPreview.url} target="_blank" rel="noopener">Open in a new tab</a><button className="button button--subtle" type="button" onClick={() => { URL.revokeObjectURL(pdfPreview.url); setPdfPreview(null); }}>Close</button></div><iframe title="Exported resume PDF" src={pdfPreview.url} /></section> : null}
      {shareOpen ? <ReviewShareDialog key={activeResumeId} resumeId={activeResumeId} prepare={prepareReviewShare} close={() => setShareOpen(false)} /> : null}
      <section className="version-toolbar" aria-label="Resume version controls">
        <label><span>Working version</span><select disabled={studioBusy || assistantState !== "idle"} value={activeResumeId} onChange={(event) => { void selectResume(event.target.value); }}>{resumes.map((item) => <option key={item.id} value={item.id}>{item.isMaster ? "Master resume" : item.name} · v{item.revisionNumber}</option>)}</select></label>
        <div className="version-toolbar__actions"><button className="version-button" onClick={() => { void createTailoredBranch().catch((error: Error) => setNotice(error.message)); }}><Icon name="plus" size={15} /> New tailored version</button>{activeResume && !activeResume.isMaster ? <button className="version-button" onClick={() => { void syncCoreFactsToMaster(); }}>Sync core facts to master</button> : null}<button className="version-button" onClick={() => setHistoryOpen((current) => !current)}>{historyOpen ? "Hide history" : "Version history"}</button></div>
      </section>
      {historyOpen ? <section className="version-history" aria-label="Version history"><div><p>Immutable history</p><h2>{activeResume?.name || "Resume"}</h2></div><div className="version-history__entries">{revisions.map((revision) => <div key={revision.id} className="version-history__entry"><span><b>v{revision.revisionNumber}</b><small>{revision.changeSummary}</small><time>{new Date(revision.createdAt).toLocaleString(resume.locale)}</time></span><button disabled={studioBusy} onClick={() => { void restoreVersion(revision.id); }}>Restore as new</button></div>)}</div></section> : null}

      <div className="studio-context">
        <div className="studio-tabs" role="group" aria-label="Resume steps">
          <button className="studio-tab" onClick={() => { setTab("resume"); setEditorStep("details"); setView("editor"); }} aria-pressed={tab === "resume" && editorStep === "details" && view === "editor"}>Your details</button>
          <button className="studio-tab" onClick={() => { setTab("resume"); setEditorStep("experience"); setView("editor"); }} aria-pressed={tab === "resume" && editorStep === "experience" && view === "editor"}>Experience and projects</button>
          <button className="studio-tab" onClick={() => { setTab("job"); setView("editor"); }} aria-pressed={tab === "job" && view === "editor"}>Target job</button>
          <button className="studio-tab" onClick={() => setView("review")} aria-pressed={view === "review"}>Review</button>
          <button className="studio-tab" onClick={() => setView("preview")} aria-pressed={view === "preview"}>Preview</button>
        </div>
        <div className="studio-context__fit">{hasTarget ? <><span>Estimated job fit</span><b>{report.overall}</b><small>/100</small></> : <span>Add a target job to see your match</span>}</div>
      </div>

      <div className={`studio-grid studio-view--${view}`}>
        <section className="studio-editor" aria-label="Resume editor">
          <fieldset className="studio-edit-fields" disabled={studioBusy}>
          {undoRemoval ? <div className="studio-message" role="status">Item removed. <button type="button" className="version-button" onClick={undoRemoval}>Undo</button></div> : null}
          {tab === "resume" ? <>
            {editorStep === "details" ? <>
            <div className="panel-heading"><h2>Your details</h2></div>
            <p className="panel-copy">Add a headline and the contact details you want employers to see.</p>
            <label className="editor-label" htmlFor="resume-headline">Professional headline</label>
            <input id="resume-headline" className="template-select" value={resume.title === "Your professional title" ? "" : resume.title} onChange={(event) => setResume((current) => ({ ...current, title: event.target.value }))} placeholder="Example: Graduate software developer" maxLength={140} />
            <div className="identity-lock"><Icon name="shield" size={18} /><span><b>Identity protected</b><small>Your verified name and email cannot be edited by a resume or the assistant.</small></span></div>
            <section className="profile-contact-card" aria-label="Verified contact details">
              <div className="profile-contact-card__heading"><div><p>Shared across every resume</p><h3>Verified contact card</h3></div><Icon name="shield" size={17} /></div>
              <div className="profile-contact-card__fields">
                <label>Full name<input value={resume.name} readOnly aria-readonly="true" /></label>
                <label>Verified email<input value={resume.email} readOnly aria-readonly="true" /></label>
                <label>Country / region<select value={phoneCountries.find((country) => country.dialCode === profileContact.phoneCountryCode)?.dialCode + "|" + (phoneCountries.find((country) => country.dialCode === profileContact.phoneCountryCode)?.code || "IN")} onChange={(event) => setProfileContact((current) => ({ ...current, phoneCountryCode: event.target.value.split("|")[0] }))}>{phoneCountries.map((country) => <option key={country.code} value={country.dialCode + "|" + country.code}>{country.label} ({country.dialCode})</option>)}</select></label>
                <label>Mobile number<input type="tel" inputMode="numeric" autoComplete="tel-national" value={profileContact.phoneNationalNumber} onChange={(event) => setProfileContact((current) => ({ ...current, phoneNationalNumber: event.target.value.replace(/[^0-9]/g, "").slice(0, 15) }))} placeholder="9876543210" /></label>
                <label className="profile-contact-card__wide">Address / location<input list="address-suggestions" autoComplete="street-address" value={profileContact.address} onChange={(event) => setProfileContact((current) => ({ ...current, address: event.target.value }))} placeholder="Bengaluru, Karnataka, India" maxLength={180} /></label>
                <label>LinkedIn<input type="url" autoComplete="url" value={profileContact.linkedin} onChange={(event) => setProfileContact((current) => ({ ...current, linkedin: event.target.value }))} placeholder="https://linkedin.com/in/you" /></label>
                <label>GitHub<input type="url" autoComplete="url" value={profileContact.github} onChange={(event) => setProfileContact((current) => ({ ...current, github: event.target.value }))} placeholder="https://github.com/you" /></label>
                <label className="profile-contact-card__wide">Portfolio (optional)<input type="url" autoComplete="url" value={profileContact.website} onChange={(event) => setProfileContact((current) => ({ ...current, website: event.target.value }))} placeholder="https://your-site.dev" /></label>
              </div>
              <button type="button" className="profile-contact-card__save" onClick={() => { void saveProfileContact(); }} disabled={profileState === "saving"}>{profileState === "saving" ? "Saving protected details…" : "Save verified contact details"}</button>
            </section>
            <details className="studio-advanced"><summary>Template and layout</summary>
            <label className="editor-label" htmlFor="resume-template">ATS-safe template</label>
            <select id="resume-template" className="template-select" value={resume.templateId || "clarity"} onChange={(event) => { setResume((current) => ({ ...current, templateId: event.target.value as ResumeDocument["templateId"] })); setSavingState("Unsaved edits"); }}>{resumeTemplates.map((template) => <option key={template.id} value={template.id}>{template.name} — {template.description}</option>)}</select>
            <div className="template-recommendation"><span><b>Recommended: {resumeTemplates.find((template) => template.id === templateRecommendation.templateId)?.name}</b>{templateRecommendation.reason}</span>{resume.templateId !== templateRecommendation.templateId ? <button type="button" onClick={() => { setResume((current) => ({ ...current, templateId: templateRecommendation.templateId })); setSavingState("Unsaved edits"); }}>Use recommendation</button> : null}</div>
            <label className="editor-label" htmlFor="resume-locale">Document locale</label>
            <select id="resume-locale" className="template-select" value={resume.locale} onChange={(event) => { setResume((current) => ({ ...current, locale: event.target.value })); setSavingState("Unsaved edits"); }}><option value="en-IN">English · India</option><option value="en-US">English · United States</option><option value="en-GB">English · United Kingdom</option><option value="de-DE">Deutsch · Deutschland</option><option value="fr-FR">Français · France</option></select>
            <div className="section-order" aria-label="Resume section order">
              <div><b>Section order</b><small>Drag to reorder your preview and PDF.</small></div>
              <ol>{resume.sectionOrder.map((section, index) => <li key={section} draggable onDragStart={() => setDraggedSection(section)} onDragEnd={() => setDraggedSection(null)} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (draggedSection) moveSectionTo(draggedSection, section); setDraggedSection(null); }} className={draggedSection === section ? "section-order__item section-order__item--dragging" : "section-order__item"}><span aria-hidden="true">⋮⋮</span><b>{sectionLabels[section]}</b><div><button type="button" aria-label={`Move ${sectionLabels[section]} up`} disabled={index === 0} onClick={() => moveSection(section, -1)}>↑</button><button type="button" aria-label={`Move ${sectionLabels[section]} down`} disabled={index === resume.sectionOrder.length - 1} onClick={() => moveSection(section, 1)}>↓</button></div></li>)}</ol>
            </div>
            </details>
            <label className="editor-label" htmlFor="summary">Professional summary</label>
            <textarea id="summary" className="summary-editor" value={resume.summary} onChange={(event) => updateSummary(event.target.value)} rows={4} />
            <button type="button" className="button studio-next" onClick={() => setEditorStep("experience")}>Next: Experience and projects</button>
            </> : <>
            <div className="panel-heading"><h2>Experience and projects</h2></div>
            <p className="panel-copy">Start with work, projects, or education. Add the sections that apply to you.</p>
            <div className="editor-section"><div className="editor-section__heading"><span>Experience</span><button type="button" aria-label="Add experience" onClick={addExperience}>+ Add</button></div>{resume.experience.map((role, index) => <div key={role.id} className="experience-editor"><button type="button" className="experience-accordion" onClick={() => setExpandedExperienceId((current) => current === role.id ? null : role.id)}><span><b>{role.role || "New experience"}</b><small>{role.company} · {role.dates}</small></span><Icon name="chevron-down" size={17} /></button>{expandedExperienceId === role.id ? <div className="experience-editor__fields"><label>Role<input value={role.role} onChange={(event) => updateExperience(role.id, "role", event.target.value)} /></label><label>Company<input value={role.company} onChange={(event) => updateExperience(role.id, "company", event.target.value)} /></label><label>Dates<input value={role.dates} onChange={(event) => updateExperience(role.id, "dates", event.target.value)} /></label><label>Location<input value={role.location} onChange={(event) => updateExperience(role.id, "location", event.target.value)} /></label><span className="experience-editor__bullets">Evidence bullets</span>{role.bullets.map((bullet, bulletIndex) => <div className="studio-edit-bullet" key={bullet.id}><label>Experience bullet {bulletIndex + 1}<textarea value={bullet.text} rows={3} onChange={(event) => updateBullet(role.id, bullet.id, event.target.value)} /></label><button type="button" className="studio-remove" onClick={() => removeBullet("experience", role.id, bullet.id)}>Remove bullet {bulletIndex + 1}</button></div>)}<button type="button" className="experience-editor__add" onClick={() => addBullet(role.id)}><Icon name="plus" size={14} /> Add evidence bullet</button><button type="button" className="studio-remove" onClick={() => removeEntry("experience", index)}>Remove experience</button></div> : null}</div>)}</div>
            <div className="editor-section"><div className="editor-section__heading"><span>Skills & proof</span><button type="button" aria-label="Add skill" onClick={addSkill}><Icon name="plus" size={17} /></button></div><div className="skill-cloud">{resume.skills.map((skill, index) => <span key={skill}>{skill} <button type="button" className="studio-remove" onClick={() => removeEntry("skills", index)} aria-label={`Remove ${skill}`}>×</button></span>)}</div><div className="skill-add"><input aria-label="Add a skill" list="skill-suggestions" value={newSkill} onChange={(event) => setNewSkill(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSkill(); } }} placeholder="Add a confirmed skill" maxLength={80} /><button type="button" onClick={addSkill}>Add</button></div></div>
            <div className="editor-section"><div className="editor-section__heading"><span>Projects</span><button type="button" aria-label="Add project" onClick={addProject}>+ Add</button></div>{resume.projects.map((project, index) => <div className="experience-editor" key={project.id}><div className="experience-editor__fields"><label>Project name<input value={project.name} onChange={(event) => updateProject(project.id, "name", event.target.value)} /></label><label>Dates<input value={project.dates} onChange={(event) => updateProject(project.id, "dates", event.target.value)} /></label><label>Link<input value={project.link} onChange={(event) => updateProject(project.id, "link", event.target.value)} placeholder="https://…" /></label><label>Description<input value={project.description} onChange={(event) => updateProject(project.id, "description", event.target.value)} /></label><span className="experience-editor__bullets">Verified project evidence</span>{project.bullets.map((bullet, bulletIndex) => <div className="studio-edit-bullet" key={bullet.id}><label>Project bullet {bulletIndex + 1}<textarea value={bullet.text} rows={3} onChange={(event) => updateProjectBullet(project.id, bullet.id, event.target.value)} /></label><button type="button" className="studio-remove" onClick={() => removeBullet("projects", project.id, bullet.id)}>Remove bullet {bulletIndex + 1}</button></div>)}<button type="button" className="experience-editor__add" onClick={() => addProjectBullet(project.id)}><Icon name="plus" size={14} /> Add project bullet</button><button type="button" className="studio-remove" onClick={() => removeEntry("projects", index)}>Remove project</button></div></div>)}</div>
            <div className="editor-section"><div className="editor-section__heading"><span>Education</span><button type="button" aria-label="Add education" onClick={addEducation}>+ Add</button></div>{resume.education.map((item, index) => <div className="experience-editor__fields" key={educationKeys[index] ?? String(index)}><label>Degree / course<input list="course-suggestions" value={item.degree} onChange={(event) => updateEducation(index, "degree", event.target.value)} maxLength={160} /></label><label>University / institution<input list="university-suggestions" value={item.school} onChange={(event) => updateEducation(index, "school", event.target.value)} maxLength={180} /></label><label>Dates<input value={item.dates} onChange={(event) => updateEducation(index, "dates", event.target.value)} maxLength={80} /></label><button type="button" className="studio-remove" onClick={() => removeEntry("education", index)}>Remove education</button></div>)}</div>
            <div className="editor-section"><div className="editor-section__heading"><span>Certifications</span><button type="button" aria-label="Add certification" onClick={addCertification}>+ Add</button></div>{resume.certifications.map((certification, index) => <div className="experience-editor__fields" key={certification.id}><label>Certification<input value={certification.name} onChange={(event) => updateCertification(certification.id, "name", event.target.value)} /></label><label>Issuer<input value={certification.issuer} onChange={(event) => updateCertification(certification.id, "issuer", event.target.value)} /></label><label>Date<input value={certification.date} onChange={(event) => updateCertification(certification.id, "date", event.target.value)} /></label><label>Credential ID<input value={certification.credentialId} onChange={(event) => updateCertification(certification.id, "credentialId", event.target.value)} /></label><label>Credential link<input value={certification.url} onChange={(event) => updateCertification(certification.id, "url", event.target.value)} placeholder="https://…" /></label><button type="button" className="studio-remove" onClick={() => removeEntry("certifications", index)}>Remove certification</button></div>)}</div>
            <button type="button" className="button studio-next" onClick={() => setTab("job")}>Next: Add a target job</button>
            </>}
            <datalist id="address-suggestions">{addressSuggestions.map((suggestion) => <option value={suggestion} key={suggestion} />)}</datalist>
            <datalist id="skill-suggestions">{skillSuggestions.map((suggestion) => <option value={suggestion} key={suggestion} />)}</datalist>
            <datalist id="university-suggestions">{universitySuggestions.map((suggestion) => <option value={suggestion} key={suggestion} />)}</datalist>
            <datalist id="course-suggestions">{courseSuggestions.map((suggestion) => <option value={suggestion} key={suggestion} />)}</datalist>
          </> : <>
            <div className="panel-heading"><h2>Target job</h2></div>
            <label className="editor-label" htmlFor="target-title">Job title</label>
            <input id="target-title" className="template-select" value={target.title} maxLength={140} onChange={(event) => setTarget((current) => ({ ...current, title: event.target.value }))} />
            <label className="editor-label" htmlFor="target-company">Company (optional)</label>
            <input id="target-company" className="template-select" value={target.company} maxLength={140} onChange={(event) => setTarget((current) => ({ ...current, company: event.target.value }))} />
            <p className="panel-copy">Paste a complete job description. We surface requirements that your resume can genuinely support.</p>
            <label className="editor-label" htmlFor="job-description">Job description</label>
            <textarea id="job-description" className="job-editor" value={jobDescription} onChange={(event) => { setTarget((current) => ({ ...current, description: event.target.value })); setSavingState("Unsaved edits"); }} rows={18} maxLength={20_000} />
            <div className="job-source-note"><Icon name="scan" size={17} /><span>{hasTarget ? "Ready for review. This job description saves with your draft." : `${jobDescriptionLines}/${minimumJobDescriptionLines} lines. ${jobDescriptionRequirement}`}</span></div>
            <button type="button" className="button studio-next" onClick={() => setView("review")}>Next: Review</button>
          </>}
          </fieldset>
        </section>

        <article className="resume-stage" aria-label="Resume preview">
          <div className="resume-stage__bar"><span><i className="live-dot" /> Live ATS-safe preview</span><button onClick={() => { setTab("resume"); setView("editor"); }}>Edit resume</button></div>
          <div className={`resume-paper resume-paper--${resume.templateId || "clarity"}`} id="resume-export"><header className="resume-paper__header"><div><h2>{resume.name}</h2><p>{resume.title}</p></div><address>{[resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.website].filter(Boolean).map((item) => <span key={item}>{item}<br /></span>)}</address></header><div className="resume-paper__rule" />{resume.sectionOrder.map(previewSection)}</div>
        </article>

        <aside className="diagnostics-panel" aria-label="Resume review">
          <div className="panel-heading"><h2>Review your resume</h2></div>
          <p className="panel-copy">Check your details and preview the resume before downloading.</p>
          <div className="studio-review-actions"><button type="button" className="button button--subtle" disabled={studioBusy} onClick={() => void exportResume(true)}>Preview exported PDF</button><button type="button" className="button" disabled={studioBusy} onClick={() => void exportResume()}>Download PDF</button></div>
          {!hasTarget ? <p className="parser-note">Add a detailed job description to see your estimated match.</p> : <details className="studio-advanced"><summary>How this resume matches the job</summary>
          <div className="diagnostics-score"><div className="diagnostics-score__ring"><strong>{report.overall}</strong><span>evidence fit</span></div><div><p>ATS compatibility & job evidence</p><b>{report.atsCompatibility}% parse-safe · {report.jobMatch}% job match</b><small>{report.evidenceQuality}% evidence quality · not a hiring guarantee</small></div></div>
          <div className="diagnostics-section"><div className="diagnostics-section__title"><h2>Explainable score</h2></div><p className="parser-note">{report.scoringProfile.label} · requirement evidence, parser safety, and ABC bullets</p>{report.categories.map((category) => <div className="score-row" key={category.key}><div><span>{category.label}</span><b>{category.value}</b></div><i><i style={{ width: category.value + "%" }} /></i></div>)}</div>
          <div className="diagnostics-section"><div className="diagnostics-section__title"><h2>Score history</h2><span className="diagnostics-count">{scoreHistory.length}</span></div>{scoreHistory.length ? <><div className="score-history">{scoreHistory.slice(0, 4).map((entry) => <div key={entry.id}><b>{entry.overall}</b><span>{entry.jobLabel}</span><time>{new Date(entry.createdAt).toLocaleDateString(resume.locale)}</time></div>)}</div>{scoreDelta <= -4 ? <p className="score-drop">This draft is {Math.abs(scoreDelta)} points below its last saved score. Review the highlighted evidence before exporting.</p> : null}</> : <p className="parser-note">Your first saved role comparison will appear here.</p>}</div>
          <div className="diagnostics-section"><div className="diagnostics-section__title"><h2>Requirement evidence</h2><span className="diagnostics-count">{report.matched.length}/{report.matched.length + report.missing.length}</span></div><div className="requirement-list">{report.requirements.map((requirement) => <span className={requirement.status === "matched" ? "requirement requirement--matched" : "requirement requirement--missing"} key={requirement.requirement} title={requirement.matchType === "missing" ? "No confirmed evidence yet" : requirement.matchType + " evidence"}>{requirement.status === "matched" ? <Icon name="check" size={13} /> : null} {requirement.priority === "must" ? "Must: " : "Preferred: "}{requirement.requirement}</span>)}</div></div>
          <div className="diagnostics-section"><div className="diagnostics-section__title"><h2>Parser simulations</h2><span className="diagnostics-count">{Math.min(...report.parsers.map((parser) => parser.confidence))}%</span></div>{report.parsers.map((parser) => <div className="parser-profile" key={parser.profile}><div><b>{parser.label}</b><span>{parser.confidence}% confidence · {parser.parsedSections.length} sections</span></div>{parser.warnings.length ? <p>{parser.warnings[0].message}</p> : <p>Clear reading order for this parser profile.</p>}</div>)}</div>
          <div className="diagnostics-section diagnostics-section--findings"><div className="diagnostics-section__title"><h2>Fixes with a reason</h2><span className="diagnostics-count">{report.findings.length}</span></div>{report.findings.map((finding) => <div className={"finding finding--" + finding.severity} key={finding.id}><span className="finding__dot" /><div><b>{finding.title}</b><p>{finding.detail}</p></div></div>)}</div>
          </details>}
          <label className="ai-consent"><input type="checkbox" checked={aiConsent} onChange={(event) => setAiConsent(event.target.checked)} /><span>I consent to send my redacted career evidence and this job description to the configured free-tier Gemini API for these suggestions. Contact details are excluded.</span></label>
          {pendingGeneration && !pendingDraft ? <div className="studio-review-actions"><button type="button" className="button" disabled={studioBusy} onClick={() => void resumeGenerationCheck()}>Check previous draft</button><button type="button" className="button button--subtle" disabled={studioBusy} onClick={() => clearGeneration(activeResumeId)}>Dismiss request</button></div> : null}
          <button className="generate-button" onClick={() => { void generateTailoredDraft(); }} disabled={studioBusy || !hasTarget || Boolean(pendingGeneration) || Boolean(pendingDraft)}>{aiState === "loading" ? <><span className="button-spinner" /> Tailoring from your evidence…</> : <><Icon name="magic" size={18} /> Generate tailored draft</>}</button>
          <details className="studio-advanced"><summary>Assistant and interview tools</summary>
          <div className="ai-secondary-actions"><button disabled={aiState === "loading"} onClick={() => { void generateCareerStrategy(); }}>Career positioning</button><button disabled={aiState === "loading"} onClick={() => { void generateInterviewPreparation(); }}>Interview practice</button></div>
          <section className="assistant-chat" aria-label="Resume editing assistant"><div className="assistant-chat__heading"><div><p>Gemini resume assistant</p><h2>Ask it to edit your builder</h2></div><Icon name="magic" size={18} /></div><p>It can propose changes across your summary, experience, skills, projects, education, certifications, template, and section order. Your name, email, and contact card stay locked.</p><textarea value={assistantQuestion} onChange={(event) => setAssistantQuestion(event.target.value)} rows={3} maxLength={1600} placeholder="Example: Make my product experience more specific for this job, keep every claim truthful, and move projects above skills." /><button type="button" className="assistant-chat__send" disabled={assistantState !== "idle"} onClick={() => { void askResumeAssistant(); }}>{assistantState === "loading" ? <><span className="button-spinner" /> Preparing a proposal…</> : <><Icon name="arrow-right" size={15} /> Ask assistant</>}</button>{assistantProposal ? <div className="assistant-proposal"><b>{assistantProposal.message}</b>{assistantProposal.changes.length ? <ul>{assistantProposal.changes.map((change) => <li key={change}>{change}</li>)}</ul> : <p>The assistant kept the structure unchanged and made only safe wording edits.</p>}<div><button type="button" onClick={() => { void applyAssistantProposal(); }} disabled={assistantState === "applying"}>{assistantState === "applying" ? "Applying…" : "Apply as new version"}</button><button type="button" onClick={() => { setAssistantProposal(null); setNotice("Assistant proposal discarded. Your resume was not changed."); }}>Discard</button></div></div> : null}</section>
          </details>
          {pendingDraft ? <section className="ai-review-card"><div><p>AI suggestions — not applied</p><b>Choose only the claims you can verify</b></div><label><input type="checkbox" checked={acceptSummary} onChange={(event) => setAcceptSummary(event.target.checked)} /><span>Replace the profile summary</span></label><div className="draft-comparison"><p><b>Current summary</b><br />{resume.summary || "No summary yet."}</p><p><b>Suggested summary</b><br />{pendingDraft.summary}</p></div>{pendingDraft.bullets.map((bullet) => <label key={bullet.id}><input type="checkbox" checked={acceptedBulletIds.includes(bullet.id)} onChange={() => toggleBullet(bullet.id)} /><div className="draft-comparison"><p><b>Current bullet</b><br />{resume.experience.flatMap((role) => role.bullets).find((item) => item.id === bullet.id)?.text || "Unavailable"}</p><p><b>Suggested bullet</b><br />{bullet.text}</p></div></label>)}<div className="ai-review-card__actions"><button onClick={applyAcceptedSuggestions}>Apply selected</button><button onClick={() => { setPendingDraft(null); clearGeneration(activeResumeId); setNotice("AI suggestions discarded. Your resume was not changed."); }}>Discard</button></div></section> : null}
          {careerStrategy ? <section className="ai-review-card ai-review-card--strategy"><div><p>Career positioning — guidance</p><b>{careerStrategy.positioningSummary}</b></div><div className="strategy-grid"><div><span>Emphasize</span>{careerStrategy.emphasize.map((item) => <p key={item}>{item}</p>)}</div><div><span>Use carefully</span>{careerStrategy.deemphasize.map((item) => <p key={item}>{item}</p>)}</div>{careerStrategy.gapLanguage.length ? <div><span>Truthful framing</span>{careerStrategy.gapLanguage.map((item) => <p key={item}>{item}</p>)}</div> : null}</div></section> : null}
          {interviewPrep ? <section className="ai-review-card ai-review-card--strategy"><div><p>Interview practice</p><b>{interviewPrep.practiceNote}</b></div>{interviewPrep.questions.map((item, index) => <div className="interview-question" key={item.type + "-" + index}><span>{item.type}</span><b>{item.question}</b><p><strong>Why this comes up:</strong> {item.reason}</p><p><strong>Evidence to use:</strong> {item.evidenceToUse}</p><textarea value={practiceAnswers[index] || ""} onChange={(event) => setPracticeAnswers((current) => ({ ...current, [index]: event.target.value }))} rows={4} maxLength={4000} placeholder="Draft your answer here. Keep it truthful and specific." /><button type="button" disabled={answerFeedbackLoading !== null} onClick={() => { void reviewPracticeAnswer(index, item.question); }}>{answerFeedbackLoading === index ? <><span className="button-spinner" /> Reviewing…</> : "Review my answer"}</button>{answerFeedback[index] ? <div className="interview-feedback"><b>{answerFeedback[index].verdict === "ready" ? "Evidence-grounded answer" : answerFeedback[index].verdict === "needs_detail" ? "Add useful detail" : "Verify your evidence"}</b>{answerFeedback[index].strengths.length ? <p><strong>Working:</strong> {answerFeedback[index].strengths.join(" · ")}</p> : null}{answerFeedback[index].improvements.length ? <p><strong>Refine:</strong> {answerFeedback[index].improvements.join(" · ")}</p> : null}{answerFeedback[index].suggestedStructure.length ? <p><strong>Structure:</strong> {answerFeedback[index].suggestedStructure.join(" → ")}</p> : null}</div> : null}</div>)}</section> : null}
          {notice && aiState === "loading" ? <p className="ai-notice">{notice}</p> : <p className="ai-disclaimer">Free-tier Gemini is used only when you opt in. No claim is added without your evidence.</p>}
        </aside>
      </div>
    </section>
  );
}
