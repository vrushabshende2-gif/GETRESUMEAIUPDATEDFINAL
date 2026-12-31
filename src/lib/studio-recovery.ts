import { isResumeDocument } from "@/lib/ai/contracts";
import type { ResumeDocument } from "@/lib/resume";
import { parseResumeTarget, type ResumeTarget } from "@/lib/resume-target";

type PrivateFields = "name" | "email" | "phone" | "location" | "linkedin" | "github" | "website";
type DraftBackup = { resume: Omit<ResumeDocument, PrivateFields>; target: ResumeTarget; base: string; expires: number; tab: string };
const prefix = "getresume:recovery:v3:";
const lifetime = 7 * 86_400_000;

export function draftKey(resumeId: string, tab: string) { return prefix + resumeId + ":" + tab; }

export function writeDraftBackup(resume: ResumeDocument, target: ResumeTarget, base: string, tab: string) {
  const { name: _name, email: _email, phone: _phone, location: _location, linkedin: _linkedin, github: _github, website: _website, ...draft } = resume;
  void [_name, _email, _phone, _location, _linkedin, _github, _website];
  window.localStorage.setItem(draftKey(resume.id, tab), JSON.stringify({ resume: draft, target, base, expires: Date.now() + lifetime, tab } satisfies DraftBackup));
}

export function readDraftBackup(canonical: ResumeDocument) {
  try {
    const storage = window.localStorage;
    const keys = Object.keys(storage).filter((key) => key.startsWith(prefix + canonical.id + ":"));
    let newest: DraftBackup | undefined;
    for (const key of keys) {
      try {
        const value = JSON.parse(storage.getItem(key) ?? "null") as DraftBackup | null;
        if (!value || !Number.isFinite(value.expires) || value.expires <= Date.now()) { storage.removeItem(key); continue; }
        if (typeof value.base !== "string" || typeof value.tab !== "string" || value.resume?.id !== canonical.id || !isResumeDocument(value.resume)) continue;
        const target = parseResumeTarget(value.target);
        if (!newest || value.expires > newest.expires) newest = { ...value, target };
      } catch { continue; }
    }
    if (!newest) return null;
    const { name, email, phone, location, linkedin, github, website } = canonical;
    return { ...newest, resume: { ...newest.resume, name, email, phone, location, linkedin, github, website } };
  } catch { return null; }
}

export function clearDraftBackup(resumeId: string, tab: string) {
  try { window.localStorage.removeItem(draftKey(resumeId, tab)); } catch { /* Storage may be blocked. */ }
}

export function clearStudioRecovery() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith(prefix) || key.startsWith("getresume:generation:") || key.startsWith("getresume:resume-draft:v2:") || key === "getresume:job-description:v1") window.localStorage.removeItem(key);
  }
}
