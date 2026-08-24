import { recordAuditEvent } from "@/lib/audit";
import { hashToken, randomToken } from "@/lib/auth/security";
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { defaultResumeSectionOrder, normalizeResumeDocument, sampleResume, type ResumeDocument } from "@/lib/resume";

type ResumeRow = {
  id: string;
  owner_id: string;
  parent_id: string | null;
  target_job_id: string | null;
  name: string;
  content_json: string;
  is_master: number;
  created_at: string;
  updated_at: string;
};

type RevisionRow = {
  id: string;
  revision_number: number;
  content_json: string;
  change_summary: string;
  created_at: string;
};

export type ResumeSummary = {
  id: string;
  name: string;
  parentId: string | null;
  targetJobId: string | null;
  isMaster: boolean;
  revisionNumber: number;
  createdAt: string;
  updatedAt: string;
};

export type ResumeRevision = {
  id: string;
  revisionNumber: number;
  changeSummary: string;
  createdAt: string;
};

export type ResumeWorkspace = {
  activeResume: ResumeDocument;
  resumes: ResumeSummary[];
};

export type CareerProfile = {
  headline: string;
  strengths: string[];
  preferences: {
    roles: string[];
    locations: string[];
    workModes: ("remote" | "hybrid" | "onsite")[];
  };
};

export type CareerProfileSnapshot = {
  id: string;
  source: "resume" | "preferences";
  headline: string;
  strengths: string[];
  roles: string[];
  createdAt: string;
};

/** Contact fields shared by every resume under one verified account. */
export type ProfileContact = {
  phoneCountryCode: string;
  phoneNationalNumber: string;
  address: string;
  linkedin: string;
  github: string;
  website: string;
};

const emptyCareerProfile: CareerProfile = {
  headline: "",
  strengths: [],
  preferences: { roles: [], locations: [], workModes: [] },
};

export const emptyProfileContact: ProfileContact = {
  phoneCountryCode: "+91",
  phoneNationalNumber: "",
  address: "",
  linkedin: "",
  github: "",
  website: "",
};

function now() { return new Date().toISOString(); }

function starterResume(user: SessionUser): ResumeDocument {
  return applyProfileContact({
    id: randomToken(16),
    templateId: "clarity",
    name: user.fullName,
    title: "Your professional title",
    email: user.email,
    location: "",
    phone: "",
    website: "",
    linkedin: "",
    github: "",
    summary: "",
    skills: [],
    experience: [],
    projects: [],
    education: [],
    certifications: [],
    sectionOrder: defaultResumeSectionOrder,
    locale: "en-IN",
  }, user, getProfileContact(user));
}

function isLegacyDemoResume(resume: ResumeDocument) {
  return resume.title === sampleResume.title
    && resume.summary === sampleResume.summary
    && resume.skills.join("|") === sampleResume.skills.join("|")
    && resume.experience.length === sampleResume.experience.length
    && resume.experience[0]?.company === sampleResume.experience[0]?.company;
}

function parseResume(row: Pick<ResumeRow, "content_json">, user: SessionUser, contact = getProfileContact(user)) {
  return applyProfileContact(normalizeResumeDocument(JSON.parse(row.content_json) as ResumeDocument), user, contact);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map((key) => JSON.stringify(key) + ":" + stableJson(record[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function shortCareerItems(values: string[], maximum = 8) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].slice(0, maximum);
}

function recordCareerSnapshot(user: SessionUser, source: CareerProfileSnapshot["source"], input: Omit<CareerProfileSnapshot, "id" | "source" | "createdAt">, timestamp = now()) {
  const snapshot = {
    headline: input.headline.trim().slice(0, 240),
    strengths: shortCareerItems(input.strengths),
    roles: shortCareerItems(input.roles, 6),
  };
  db.prepare([
    "INSERT OR IGNORE INTO career_profile_snapshots (id, user_id, source, snapshot_json, created_at)",
    "VALUES (?, ?, ?, ?, ?)",
  ].join(" ")).run(randomToken(16), user.id, source, JSON.stringify(snapshot), timestamp);
}

function recordMasterResumeSnapshot(user: SessionUser, resume: ResumeDocument, timestamp = now()) {
  recordCareerSnapshot(user, "resume", {
    headline: resume.title === "Your professional title" ? "" : resume.title,
    strengths: resume.skills,
    roles: [resume.title, ...resume.experience.map((entry) => entry.role)],
  }, timestamp);
}

function ensureIdentity(user: SessionUser, resume: ResumeDocument) {
  if (resume.name !== user.fullName || resume.email !== user.email) {
    throw new Error("Your verified name and email cannot be changed inside a resume.");
  }
}

function contactFromRow(row: { phone_country_code: string; phone_national_number: string; address: string; linkedin: string; github: string; website: string } | undefined): ProfileContact {
  if (!row) return { ...emptyProfileContact };
  return {
    phoneCountryCode: row.phone_country_code || emptyProfileContact.phoneCountryCode,
    phoneNationalNumber: row.phone_national_number || "",
    address: row.address || "",
    linkedin: row.linkedin || "",
    github: row.github || "",
    website: row.website || "",
  };
}

function formattedPhone(contact: ProfileContact) {
  return contact.phoneNationalNumber ? contact.phoneCountryCode + " " + contact.phoneNationalNumber : "";
}

function applyProfileContact(resume: ResumeDocument, user: SessionUser, contact: ProfileContact): ResumeDocument {
  return {
    ...resume,
    name: user.fullName,
    email: user.email,
    phone: formattedPhone(contact),
    location: contact.address,
    linkedin: contact.linkedin,
    github: contact.github,
    website: contact.website,
  };
}

export function getProfileContact(user: SessionUser): ProfileContact {
  const row = db.prepare("SELECT phone_country_code, phone_national_number, address, linkedin, github, website FROM profile_contacts WHERE user_id = ? LIMIT 1")
    .get(user.id) as { phone_country_code: string; phone_national_number: string; address: string; linkedin: string; github: string; website: string } | undefined;
  return contactFromRow(row);
}

function validateUrl(value: string, label: string, host?: RegExp) {
  if (!value) return;
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error("Enter a valid " + label + " URL."); }
  if (parsed.protocol !== "https:") throw new Error("Use an https URL for " + label + ".");
  if (host && !host.test(parsed.hostname)) throw new Error("Enter a valid " + label + " URL.");
}

function normalizedProfileContact(input: ProfileContact): ProfileContact {
  const phoneCountryCode = input.phoneCountryCode.trim();
  const phoneNationalNumber = input.phoneNationalNumber.replace(/[^0-9]/g, "");
  const address = input.address.trim().replace(/\s+/g, " ");
  const linkedin = input.linkedin.trim();
  const github = input.github.trim();
  const website = input.website.trim();
  if (!/^\+\d{1,4}$/.test(phoneCountryCode)) throw new Error("Choose a valid country calling code.");
  if (input.phoneNationalNumber.trim() && (phoneNationalNumber.length < 6 || phoneNationalNumber.length > 15)) throw new Error("Enter a valid mobile number without an extension.");
  if (address && (address.length < 3 || address.length > 180)) throw new Error("Enter an address between 3 and 180 characters.");
  validateUrl(linkedin, "LinkedIn", /(^|\.)linkedin\.com$/i);
  validateUrl(github, "GitHub", /(^|\.)github\.com$/i);
  validateUrl(website, "portfolio", undefined);
  return { phoneCountryCode, phoneNationalNumber, address, linkedin, github, website };
}

/** Updates the canonical contact card and synchronizes active resume versions. */
export function saveProfileContact(user: SessionUser, input: ProfileContact) {
  const contact = normalizedProfileContact(input);
  const timestamp = now();
  const rows = db.prepare("SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at FROM resumes WHERE owner_id = ?").all(user.id) as ResumeRow[];
  let synchronizedResumes = 0;
  db.transaction(() => {
    db.prepare([
      "INSERT INTO profile_contacts (user_id, phone_country_code, phone_national_number, address, linkedin, github, website, created_at, updated_at)",
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      "ON CONFLICT(user_id) DO UPDATE SET phone_country_code = excluded.phone_country_code, phone_national_number = excluded.phone_national_number, address = excluded.address, linkedin = excluded.linkedin, github = excluded.github, website = excluded.website, updated_at = excluded.updated_at",
    ].join(" ")).run(user.id, contact.phoneCountryCode, contact.phoneNationalNumber, contact.address, contact.linkedin, contact.github, contact.website, timestamp, timestamp);
    for (const row of rows) {
      const current = normalizeResumeDocument(JSON.parse(row.content_json) as ResumeDocument);
      const next = applyProfileContact(current, user, contact);
      if (stableJson(current) === stableJson(next)) continue;
      db.prepare("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
        .run(JSON.stringify(next), timestamp, row.id, user.id);
      createRevision(row.id, next, "Updated verified contact details", timestamp);
      synchronizedResumes += 1;
    }
    recordAuditEvent({ action: "profile.contact_updated", resourceType: "profile_contact", resourceId: user.id, userId: user.id, metadata: { synchronizedResumes } });
  })();
  return { contact, updatedAt: timestamp, synchronizedResumes };
}

function summaryFromRow(row: ResumeRow): ResumeSummary {
  const revision = db.prepare("SELECT MAX(revision_number) AS revision_number FROM resume_revisions WHERE resume_id = ?")
    .get(row.id) as { revision_number: number | null };
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    targetJobId: row.target_job_id,
    isMaster: Boolean(row.is_master),
    revisionNumber: revision.revision_number || 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createRevision(resumeId: string, resume: ResumeDocument, changeSummary: string, timestamp: string) {
  const next = db.prepare("SELECT COALESCE(MAX(revision_number), 0) + 1 AS next_revision FROM resume_revisions WHERE resume_id = ?")
    .get(resumeId) as { next_revision: number };
  db.prepare([
    "INSERT INTO resume_revisions (id, resume_id, revision_number, content_json, change_summary, created_at)",
    "VALUES (?, ?, ?, ?, ?, ?)",
  ].join(" ")).run(randomToken(16), resumeId, next.next_revision, JSON.stringify(resume), changeSummary, timestamp);
}

function ensureMasterRow(user: SessionUser): ResumeRow {
  const existing = db.prepare([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE owner_id = ? AND is_master = 1 ORDER BY created_at ASC LIMIT 1",
  ].join(" ")).get(user.id) as ResumeRow | undefined;
  if (existing) {
    try {
      const current = normalizeResumeDocument(JSON.parse(existing.content_json) as ResumeDocument);
      if (!isLegacyDemoResume(current)) return existing;
      const replacement = { ...starterResume(user), id: existing.id };
      const timestamp = now();
      db.transaction(() => {
        db.prepare("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
          .run(JSON.stringify(replacement), timestamp, existing.id, user.id);
        createRevision(existing.id, replacement, "Replaced demo content with a clean starter resume", timestamp);
        recordAuditEvent({ action: "resume.demo_replaced", resourceType: "resume", resourceId: existing.id, userId: user.id });
      })();
      return db.prepare(["SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at", "FROM resumes WHERE id = ?"].join(" ")).get(existing.id) as ResumeRow;
    } catch {
      return existing;
    }
  }

  const content = starterResume(user);
  const timestamp = now();
  db.transaction(() => {
    db.prepare("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)")
      .run(content.id, user.id, "Master resume", JSON.stringify(content), timestamp, timestamp);
    createRevision(content.id, content, "Initial version", timestamp);
    recordAuditEvent({ action: "resume.created", resourceType: "resume", resourceId: content.id, userId: user.id, metadata: { isMaster: true } });
  })();
  return db.prepare([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE id = ?",
  ].join(" ")).get(content.id) as ResumeRow;
}

function ownedResume(user: SessionUser, resumeId: string) {
  const row = db.prepare([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE id = ? AND owner_id = ? LIMIT 1",
  ].join(" ")).get(resumeId, user.id) as ResumeRow | undefined;
  if (!row) throw new Error("This resume is not available in your workspace.");
  return row;
}

export function getMasterResume(user: SessionUser) {
  return parseResume(ensureMasterRow(user), user);
}

export function getResumeWorkspace(user: SessionUser): ResumeWorkspace {
  const master = ensureMasterRow(user);
  const contact = getProfileContact(user);
  const rows = db.prepare([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE owner_id = ? ORDER BY is_master DESC, updated_at DESC",
  ].join(" ")).all(user.id) as ResumeRow[];
  return { activeResume: parseResume(master, user, contact), resumes: rows.map(summaryFromRow) };
}

export function getResumeForUser(user: SessionUser, resumeId: string) {
  return parseResume(ownedResume(user, resumeId), user);
}

export function saveResume(user: SessionUser, resumeId: string, resume: ResumeDocument, changeSummary = "Updated resume") {
  ensureIdentity(user, resume);
  const existing = ownedResume(user, resumeId);
  const safeContent = { ...applyProfileContact(normalizeResumeDocument(resume), user, getProfileContact(user)), id: existing.id };
  const current = parseResume(existing, user);
  if (stableJson(current) === stableJson(safeContent)) {
    return { resume: current, updatedAt: existing.updated_at, revisionCreated: false };
  }
  const timestamp = now();
  db.transaction(() => {
    db.prepare("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(JSON.stringify(safeContent), timestamp, existing.id, user.id);
    createRevision(existing.id, safeContent, changeSummary.trim().slice(0, 160) || "Updated resume", timestamp);
    if (existing.is_master) recordMasterResumeSnapshot(user, safeContent, timestamp);
    recordAuditEvent({ action: "resume.revised", resourceType: "resume", resourceId: existing.id, userId: user.id });
  })();
  return { resume: safeContent, updatedAt: timestamp, revisionCreated: true };
}

/** Backwards-compatible master save for existing callers. */
export function saveMasterResume(user: SessionUser, resume: ResumeDocument) {
  const master = ensureMasterRow(user);
  return saveResume(user, master.id, resume, "Updated master resume");
}

export function createResumeBranch(user: SessionUser, input: { name?: string; parentResumeId?: string; targetJobId?: string | null }) {
  const parent = ownedResume(user, input.parentResumeId || ensureMasterRow(user).id);
  const id = randomToken(16);
  const timestamp = now();
  const name = (input.name || "Tailored resume").trim().slice(0, 100) || "Tailored resume";
  const content = { ...parseResume(parent, user), id };
  db.transaction(() => {
    db.prepare([
      "INSERT INTO resumes (id, owner_id, parent_id, name, target_job_id, content_json, is_master, created_at, updated_at)",
      "VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)",
    ].join(" ")).run(id, user.id, parent.id, name, input.targetJobId || null, JSON.stringify(content), timestamp, timestamp);
    createRevision(id, content, "Created from " + parent.name, timestamp);
    recordAuditEvent({ action: "resume.branched", resourceType: "resume", resourceId: id, userId: user.id, metadata: { parentResumeId: parent.id } });
  })();
  return { resume: content, summary: summaryFromRow(ownedResume(user, id)) };
}

/** Copies reusable career facts from a tailored branch without overwriting master positioning. */
export function syncResumeCoreFactsToMaster(user: SessionUser, resumeId: string) {
  const sourceRow = ownedResume(user, resumeId);
  if (sourceRow.is_master) throw new Error("This is already your master resume.");
  const source = parseResume(sourceRow, user);
  const masterRow = ensureMasterRow(user);
  const master = parseResume(masterRow, user);
  const result = saveResume(user, masterRow.id, {
    ...master,
    skills: source.skills,
    experience: source.experience,
    projects: source.projects,
    education: source.education,
    certifications: source.certifications,
  }, "Synced core career facts from " + sourceRow.name);
  recordAuditEvent({ action: "resume.core_facts_synced", resourceType: "resume", resourceId: masterRow.id, userId: user.id, metadata: { sourceResumeId: sourceRow.id } });
  return { ...result, sourceResumeId: sourceRow.id, masterResumeId: masterRow.id };
}

export function listResumeRevisions(user: SessionUser, resumeId: string): ResumeRevision[] {
  ownedResume(user, resumeId);
  return db.prepare([
    "SELECT id, revision_number, content_json, change_summary, created_at FROM resume_revisions",
    "WHERE resume_id = ? ORDER BY revision_number DESC",
  ].join(" ")).all(resumeId).map((row) => {
    const revision = row as RevisionRow;
    return { id: revision.id, revisionNumber: revision.revision_number, changeSummary: revision.change_summary, createdAt: revision.created_at };
  });
}

export function restoreResumeRevision(user: SessionUser, resumeId: string, revisionId: string) {
  const resume = ownedResume(user, resumeId);
  const revision = db.prepare([
    "SELECT id, revision_number, content_json, change_summary, created_at FROM resume_revisions",
    "WHERE id = ? AND resume_id = ? LIMIT 1",
  ].join(" ")).get(revisionId, resumeId) as RevisionRow | undefined;
  if (!revision) throw new Error("That resume version is not available.");
  const restored = { ...applyProfileContact(normalizeResumeDocument(JSON.parse(revision.content_json) as ResumeDocument), user, getProfileContact(user)), id: resume.id };
  const timestamp = now();
  db.transaction(() => {
    db.prepare("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(JSON.stringify(restored), timestamp, resume.id, user.id);
    createRevision(resume.id, restored, "Restored version " + revision.revision_number, timestamp);
    recordAuditEvent({ action: "resume.version_restored", resourceType: "resume", resourceId: resume.id, userId: user.id, metadata: { revisionNumber: revision.revision_number } });
  })();
  return { resume: restored, updatedAt: timestamp };
}

export function getCareerProfile(user: SessionUser): CareerProfile {
  const row = db.prepare("SELECT content_json FROM career_profiles WHERE user_id = ? LIMIT 1").get(user.id) as { content_json: string } | undefined;
  if (!row) return emptyCareerProfile;
  try {
    return JSON.parse(row.content_json) as CareerProfile;
  } catch {
    return emptyCareerProfile;
  }
}

export function listCareerProfileSnapshots(user: SessionUser): CareerProfileSnapshot[] {
  const rows = db.prepare([
    "SELECT id, source, snapshot_json, created_at FROM career_profile_snapshots",
    "WHERE user_id = ? ORDER BY created_at DESC LIMIT 24",
  ].join(" ")).all(user.id) as { id: string; source: CareerProfileSnapshot["source"]; snapshot_json: string; created_at: string }[];
  return rows.flatMap((row) => {
    try {
      const snapshot = JSON.parse(row.snapshot_json) as { headline?: unknown; strengths?: unknown; roles?: unknown };
      if (typeof snapshot.headline !== "string" || !Array.isArray(snapshot.strengths) || !Array.isArray(snapshot.roles)) return [];
      const strengths = snapshot.strengths.filter((item): item is string => typeof item === "string").slice(0, 8);
      const roles = snapshot.roles.filter((item): item is string => typeof item === "string").slice(0, 6);
      return [{ id: row.id, source: row.source, headline: snapshot.headline, strengths, roles, createdAt: row.created_at }];
    } catch {
      return [];
    }
  });
}

export function saveCareerProfile(user: SessionUser, profile: CareerProfile) {
  const timestamp = now();
  db.transaction(() => {
    db.prepare([
      "INSERT INTO career_profiles (user_id, content_json, created_at, updated_at) VALUES (?, ?, ?, ?)",
      "ON CONFLICT(user_id) DO UPDATE SET content_json = excluded.content_json, updated_at = excluded.updated_at",
    ].join(" ")).run(user.id, JSON.stringify(profile), timestamp, timestamp);
    recordCareerSnapshot(user, "preferences", {
      headline: profile.headline,
      strengths: profile.strengths,
      roles: profile.preferences.roles,
    }, timestamp);
    recordAuditEvent({ action: "career_profile.updated", resourceType: "career_profile", resourceId: user.id, userId: user.id });
  })();
  return { profile, snapshots: listCareerProfileSnapshots(user), updatedAt: timestamp };
}

export function createReviewShare(user: SessionUser, resumeId?: string) {
  const resume = ownedResume(user, resumeId || ensureMasterRow(user).id);
  const latestRevision = db.prepare("SELECT id FROM resume_revisions WHERE resume_id = ? ORDER BY revision_number DESC LIMIT 1")
    .get(resume.id) as { id: string } | undefined;
  if (!latestRevision) throw new Error("Save a resume before creating a review link.");
  const token = randomToken(24);
  db.transaction(() => {
    db.prepare("INSERT INTO review_shares (id, resume_id, revision_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)")
      .run(randomToken(16), resume.id, latestRevision.id, hashToken(token), now());
    recordAuditEvent({ action: "resume.review_shared", resourceType: "resume", resourceId: resume.id, userId: user.id, metadata: { revisionId: latestRevision.id } });
  })();
  return token;
}

export function getReviewByToken(token: string) {
  const share = db.prepare([
    "SELECT review_shares.id AS share_id, COALESCE(resume_revisions.content_json, resumes.content_json) AS content_json",
    "FROM review_shares JOIN resumes ON resumes.id = review_shares.resume_id",
    "LEFT JOIN resume_revisions ON resume_revisions.id = review_shares.revision_id",
    "WHERE review_shares.token_hash = ? AND (review_shares.expires_at IS NULL OR review_shares.expires_at > ?) LIMIT 1",
  ].join(" ")).get(hashToken(token), now()) as { share_id: string; content_json: string } | undefined;
  if (!share) return null;
  return { shareId: share.share_id, resume: JSON.parse(share.content_json) as ResumeDocument };
}

export function getReviewComments(shareId: string) {
  return db.prepare("SELECT id, author_name, body, created_at FROM review_comments WHERE review_share_id = ? ORDER BY created_at ASC").all(shareId) as { id: string; author_name: string; body: string; created_at: string }[];
}

export function addReviewComment(shareId: string, authorName: string, body: string) {
  const id = randomToken(16);
  const createdAt = now();
  db.prepare("INSERT INTO review_comments (id, review_share_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, shareId, authorName.trim(), body.trim(), createdAt);
  return { id, author_name: authorName.trim(), body: body.trim(), created_at: createdAt };
}
