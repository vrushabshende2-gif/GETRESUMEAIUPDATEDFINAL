import { recordAuditEvent } from "@/lib/audit";
import { hashToken, randomToken } from "@/lib/auth/security";
import type { SessionUser } from "@/lib/auth/service";
import { db, type DatabaseClient } from "@/lib/db";
import { defaultResumeSectionOrder, normalizeResumeDocument, sampleResume, type ResumeDocument } from "@/lib/resume";
import { emptyResumeTarget, type ResumeTarget } from "@/lib/resume-target";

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

function starterResume(user: SessionUser, contact: ProfileContact): ResumeDocument {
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
  }, user, contact);
}

function isLegacyDemoResume(resume: ResumeDocument) {
  return resume.title === sampleResume.title
    && resume.summary === sampleResume.summary
    && resume.skills.join("|") === sampleResume.skills.join("|")
    && resume.experience.length === sampleResume.experience.length
    && resume.experience[0]?.company === sampleResume.experience[0]?.company;
}

function parseResume(row: Pick<ResumeRow, "content_json">, user: SessionUser, contact: ProfileContact) {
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

async function recordCareerSnapshot(database: DatabaseClient, user: SessionUser, source: CareerProfileSnapshot["source"], input: Omit<CareerProfileSnapshot, "id" | "source" | "createdAt">, timestamp = now()) {
  const snapshot = {
    headline: input.headline.trim().slice(0, 240),
    strengths: shortCareerItems(input.strengths),
    roles: shortCareerItems(input.roles, 6),
  };
  await database.run([
    "INSERT INTO career_profile_snapshots (id, user_id, source, snapshot_json, created_at)",
    "VALUES (?, ?, ?, ?, ?)",
    "ON CONFLICT(user_id, snapshot_json) DO NOTHING",
  ].join(" "), [randomToken(16), user.id, source, JSON.stringify(snapshot), timestamp]);
}

async function recordMasterResumeSnapshot(database: DatabaseClient, user: SessionUser, resume: ResumeDocument, timestamp = now()) {
  await recordCareerSnapshot(database, user, "resume", {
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

export async function getProfileContact(user: SessionUser, database = db): Promise<ProfileContact> {
  const row = await database.get<{ phone_country_code: string; phone_national_number: string; address: string; linkedin: string; github: string; website: string }>("SELECT phone_country_code, phone_national_number, address, linkedin, github, website FROM profile_contacts WHERE user_id = ? LIMIT 1", [user.id]);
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
export async function saveProfileContact(user: SessionUser, input: ProfileContact) {
  const contact = normalizedProfileContact(input);
  const timestamp = now();
  let synchronizedResumes = 0;
  await db.transaction(async (transaction) => {
    const rows = await transaction.all<ResumeRow>("SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at FROM resumes WHERE owner_id = ? ORDER BY id" + (transaction.dialect === "postgres" ? " FOR UPDATE" : ""), [user.id]);
    await transaction.run([
      "INSERT INTO profile_contacts (user_id, phone_country_code, phone_national_number, address, linkedin, github, website, created_at, updated_at)",
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      "ON CONFLICT(user_id) DO UPDATE SET phone_country_code = excluded.phone_country_code, phone_national_number = excluded.phone_national_number, address = excluded.address, linkedin = excluded.linkedin, github = excluded.github, website = excluded.website, updated_at = excluded.updated_at",
    ].join(" "), [user.id, contact.phoneCountryCode, contact.phoneNationalNumber, contact.address, contact.linkedin, contact.github, contact.website, timestamp, timestamp]);
    for (const row of rows) {
      const current = normalizeResumeDocument(JSON.parse(row.content_json) as ResumeDocument);
      const next = applyProfileContact(current, user, contact);
      if (stableJson(current) === stableJson(next)) continue;
      const updatedAt = new Date(Math.max(Date.now(), (Date.parse(row.updated_at) || 0) + 1)).toISOString();
      await transaction.run("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?", [JSON.stringify(next), updatedAt, row.id, user.id]);
      await createRevision(transaction, row.id, next, "Updated verified contact details", updatedAt);
      synchronizedResumes += 1;
    }
    await recordAuditEvent({ action: "profile.contact_updated", resourceType: "profile_contact", resourceId: user.id, userId: user.id, metadata: { synchronizedResumes } }, transaction);
  });
  return { contact, updatedAt: timestamp, synchronizedResumes };
}

async function summaryFromRow(row: ResumeRow, database: DatabaseClient = db): Promise<ResumeSummary> {
  const revision = await database.get<{ revision_number: number | null }>("SELECT MAX(revision_number) AS revision_number FROM resume_revisions WHERE resume_id = ?", [row.id]);
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    targetJobId: row.target_job_id,
    isMaster: Boolean(row.is_master),
    revisionNumber: revision?.revision_number || 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function createRevision(database: DatabaseClient, resumeId: string, resume: ResumeDocument, changeSummary: string, timestamp: string) {
  const next = await database.get<{ next_revision: number }>("SELECT COALESCE(MAX(revision_number), 0) + 1 AS next_revision FROM resume_revisions WHERE resume_id = ?", [resumeId]);
  await database.run([
    "INSERT INTO resume_revisions (id, resume_id, revision_number, content_json, change_summary, created_at)",
    "VALUES (?, ?, ?, ?, ?, ?)",
  ].join(" "), [randomToken(16), resumeId, next?.next_revision || 1, JSON.stringify(resume), changeSummary, timestamp]);
}

async function ensureMasterRow(user: SessionUser): Promise<ResumeRow> {
  const existing = await db.get<ResumeRow>([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE owner_id = ? AND is_master = 1 ORDER BY created_at ASC LIMIT 1",
  ].join(" "), [user.id]);
  if (existing) {
    try {
      const current = normalizeResumeDocument(JSON.parse(existing.content_json) as ResumeDocument);
      if (!isLegacyDemoResume(current)) return existing;
      const replacement = { ...starterResume(user, await getProfileContact(user)), id: existing.id };
      const timestamp = now();
      await db.transaction(async (transaction) => {
        await transaction.run("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?", [JSON.stringify(replacement), timestamp, existing.id, user.id]);
        await createRevision(transaction, existing.id, replacement, "Replaced demo content with a clean starter resume", timestamp);
        await recordAuditEvent({ action: "resume.demo_replaced", resourceType: "resume", resourceId: existing.id, userId: user.id }, transaction);
      });
      return { ...existing, content_json: JSON.stringify(replacement), updated_at: timestamp };
    } catch {
      return existing;
    }
  }

  const content = starterResume(user, await getProfileContact(user));
  const timestamp = now();
  await db.transaction(async (transaction) => {
    await transaction.run("INSERT INTO resumes (id, owner_id, name, content_json, is_master, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)", [content.id, user.id, "Master resume", JSON.stringify(content), timestamp, timestamp]);
    await createRevision(transaction, content.id, content, "Initial version", timestamp);
    await recordAuditEvent({ action: "resume.created", resourceType: "resume", resourceId: content.id, userId: user.id, metadata: { isMaster: true } }, transaction);
  });
  return { id: content.id, owner_id: user.id, parent_id: null, target_job_id: null, name: "Master resume", content_json: JSON.stringify(content), is_master: 1, created_at: timestamp, updated_at: timestamp };
}

async function ownedResume(user: SessionUser, resumeId: string, database = db, lock = false) {
  const row = await database.get<ResumeRow>([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE id = ? AND owner_id = ? LIMIT 1" + (lock && database.dialect === "postgres" ? " FOR UPDATE" : ""),
  ].join(" "), [resumeId, user.id]);
  if (!row) throw new Error("This resume is not available in your workspace.");
  return row;
}

export async function getMasterResume(user: SessionUser) {
  const [master, contact] = await Promise.all([ensureMasterRow(user), getProfileContact(user)]);
  return parseResume(master, user, contact);
}

export async function getResumeWorkspace(user: SessionUser): Promise<ResumeWorkspace> {
  const master = await ensureMasterRow(user);
  const contact = await getProfileContact(user);
  const rows = await db.all<ResumeRow>([
    "SELECT id, owner_id, parent_id, target_job_id, name, content_json, is_master, created_at, updated_at",
    "FROM resumes WHERE owner_id = ? ORDER BY is_master DESC, updated_at DESC",
  ].join(" "), [user.id]);
  return { activeResume: parseResume(master, user, contact), resumes: await Promise.all(rows.map((row) => summaryFromRow(row))) };
}

export async function getResumeForUser(user: SessionUser, resumeId: string) {
  const [resume, contact] = await Promise.all([ownedResume(user, resumeId), getProfileContact(user)]);
  return parseResume(resume, user, contact);
}

export async function correctCandidateName(user: SessionUser, name: string, passwordHash: string) {
  await db.transaction(async (transaction) => {
    const lock = transaction.dialect === "postgres" ? " FOR UPDATE" : "";
    const rows = await transaction.all<ResumeRow>("SELECT * FROM resumes WHERE owner_id = ? ORDER BY id" + lock, [user.id]);
    const result = await transaction.run("UPDATE users SET full_name = ? WHERE id = ? AND password_hash = ?", [name, user.id, passwordHash]);
    if (!result.changes) throw new Error("Sign in again before changing your name.");
    const contact = await getProfileContact(user, transaction);
    for (const row of rows) {
      const resume = parseResume(row, { ...user, fullName: name }, contact);
      const timestamp = new Date(Math.max(Date.now(), (Date.parse(row.updated_at) || 0) + 1)).toISOString();
      await transaction.run("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ?", [JSON.stringify(resume), timestamp, row.id]);
      await createRevision(transaction, row.id, resume, "Corrected account name", timestamp);
    }
    await recordAuditEvent({ action: "profile.name_corrected", resourceType: "user", resourceId: user.id, userId: user.id }, transaction);
  });
}

async function readResumeTarget(database: DatabaseClient, resumeId: string) {
  return database.get<ResumeTarget>("SELECT title, company, description FROM resume_targets WHERE resume_id = ?", [resumeId]);
}

async function writeResumeTarget(database: DatabaseClient, resumeId: string, target: ResumeTarget) {
  await database.run("INSERT INTO resume_targets (resume_id, title, company, description) VALUES (?, ?, ?, ?) ON CONFLICT(resume_id) DO UPDATE SET title = excluded.title, company = excluded.company, description = excluded.description", [resumeId, target.title, target.company, target.description]);
}

export async function getResumeEditingState(user: SessionUser, resumeId: string) {
  return db.transaction(async (transaction) => {
    const row = await ownedResume(user, resumeId, transaction, true);
    const contact = await getProfileContact(user, transaction);
    const target = await readResumeTarget(transaction, resumeId);
    return { resume: parseResume(row, user, contact), target: target ?? emptyResumeTarget, hasSavedTarget: Boolean(target), updatedAt: row.updated_at };
  });
}

export async function getSavedResumeForExport(user: SessionUser, resumeId: string, expectedUpdatedAt: string) {
  const editing = await getResumeEditingState(user, resumeId);
  if (editing.updatedAt !== expectedUpdatedAt) throw new ResumeSaveConflict();
  return editing.resume;
}

export class ResumeSaveConflict extends Error {
  constructor() { super("A newer version was saved. Review the recovered edits before replacing it."); }
}

export async function saveResume(user: SessionUser, resumeId: string, resume: ResumeDocument, changeSummary = "Updated resume", options: { target?: ResumeTarget; expectedUpdatedAt?: string } = {}) {
  ensureIdentity(user, resume);
  return db.transaction(async (transaction) => {
    const existing = await ownedResume(user, resumeId, transaction, true);
    const contact = await getProfileContact(user, transaction);
    if (options.expectedUpdatedAt !== undefined && options.expectedUpdatedAt !== existing.updated_at) throw new ResumeSaveConflict();
    const safeContent = { ...applyProfileContact(normalizeResumeDocument(resume), user, contact), id: existing.id };
    const revised = stableJson(parseResume(existing, user, contact)) !== stableJson(safeContent);
    const priorTarget = options.target && await readResumeTarget(transaction, resumeId);
    const targetChanged = options.target && (!priorTarget || stableJson(priorTarget) !== stableJson(options.target));
    if (!revised && !targetChanged) return { resume: safeContent, updatedAt: existing.updated_at, revisionCreated: false };
    const timestamp = new Date(Math.max(Date.now(), (Date.parse(existing.updated_at) || 0) + 1)).toISOString();
    await transaction.run("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?", [JSON.stringify(safeContent), timestamp, existing.id, user.id]);
    if (options.target && targetChanged) await writeResumeTarget(transaction, resumeId, options.target);
    if (revised) {
      await createRevision(transaction, existing.id, safeContent, changeSummary.trim().slice(0, 160) || "Updated resume", timestamp);
      if (existing.is_master) await recordMasterResumeSnapshot(transaction, user, safeContent, timestamp);
      await recordAuditEvent({ action: "resume.revised", resourceType: "resume", resourceId: existing.id, userId: user.id }, transaction);
    }
    return { resume: safeContent, updatedAt: timestamp, revisionCreated: revised };
  });
}

/** Backwards-compatible master save for existing callers. */
export async function saveMasterResume(user: SessionUser, resume: ResumeDocument) {
  const master = await ensureMasterRow(user);
  return saveResume(user, master.id, resume, "Updated master resume");
}

export async function createResumeBranch(user: SessionUser, input: { name?: string; parentResumeId?: string; targetJobId?: string | null; target?: ResumeTarget; expectedUpdatedAt?: string }) {
  const master = input.parentResumeId ? null : await ensureMasterRow(user);
  const parentId = input.parentResumeId || master!.id;
  const id = randomToken(16);
  const timestamp = now();
  const name = (input.name || "Tailored resume").trim().slice(0, 100) || "Tailored resume";
  const { content, parent } = await db.transaction(async (transaction) => {
    const parent = await ownedResume(user, parentId, transaction, true);
    if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== parent.updated_at) throw new ResumeSaveConflict();
    const content = { ...parseResume(parent, user, await getProfileContact(user, transaction)), id };
    await transaction.run([
      "INSERT INTO resumes (id, owner_id, parent_id, name, target_job_id, content_json, is_master, created_at, updated_at)",
      "VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)",
    ].join(" "), [id, user.id, parent.id, name, input.targetJobId || null, JSON.stringify(content), timestamp, timestamp]);
    if (input.target) await writeResumeTarget(transaction, id, input.target);
    await createRevision(transaction, id, content, "Created from " + parent.name, timestamp);
    await recordAuditEvent({ action: "resume.branched", resourceType: "resume", resourceId: id, userId: user.id, metadata: { parentResumeId: parent.id } }, transaction);
    return { content, parent };
  });
  return { resume: content, summary: await summaryFromRow({ id, owner_id: user.id, parent_id: parent.id, target_job_id: input.targetJobId || null, name, content_json: JSON.stringify(content), is_master: 0, created_at: timestamp, updated_at: timestamp }) };
}

/** Copies reusable career facts from a tailored branch without overwriting master positioning. */
export async function syncResumeCoreFactsToMaster(user: SessionUser, resumeId: string) {
  const sourceRow = await ownedResume(user, resumeId);
  if (sourceRow.is_master) throw new Error("This is already your master resume.");
  const [contact, masterRow] = await Promise.all([getProfileContact(user), ensureMasterRow(user)]);
  const source = parseResume(sourceRow, user, contact);
  const master = parseResume(masterRow, user, contact);
  const result = await saveResume(user, masterRow.id, {
    ...master,
    skills: source.skills,
    experience: source.experience,
    projects: source.projects,
    education: source.education,
    certifications: source.certifications,
  }, "Synced core career facts from " + sourceRow.name);
  await recordAuditEvent({ action: "resume.core_facts_synced", resourceType: "resume", resourceId: masterRow.id, userId: user.id, metadata: { sourceResumeId: sourceRow.id } });
  return { ...result, sourceResumeId: sourceRow.id, masterResumeId: masterRow.id };
}

export async function listResumeRevisions(user: SessionUser, resumeId: string): Promise<ResumeRevision[]> {
  await ownedResume(user, resumeId);
  const rows = await db.all<RevisionRow>([
    "SELECT id, revision_number, content_json, change_summary, created_at FROM resume_revisions",
    "WHERE resume_id = ? ORDER BY revision_number DESC",
  ].join(" "), [resumeId]);
  return rows.map((revision) => {
    return { id: revision.id, revisionNumber: revision.revision_number, changeSummary: revision.change_summary, createdAt: revision.created_at };
  });
}

export async function restoreResumeRevision(user: SessionUser, resumeId: string, revisionId: string, expectedUpdatedAt?: string) {
  await ownedResume(user, resumeId);
  const revision = await db.get<RevisionRow>([
    "SELECT id, revision_number, content_json, change_summary, created_at FROM resume_revisions",
    "WHERE id = ? AND resume_id = ? LIMIT 1",
  ].join(" "), [revisionId, resumeId]);
  if (!revision) throw new Error("That resume version is not available.");
  return db.transaction(async (transaction) => {
    const resume = await ownedResume(user, resumeId, transaction, true);
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== resume.updated_at) throw new ResumeSaveConflict();
    const restored = { ...applyProfileContact(normalizeResumeDocument(JSON.parse(revision.content_json) as ResumeDocument), user, await getProfileContact(user, transaction)), id: resume.id };
    const timestamp = new Date(Math.max(Date.now(), (Date.parse(resume.updated_at) || 0) + 1)).toISOString();
    await transaction.run("UPDATE resumes SET content_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?", [JSON.stringify(restored), timestamp, resume.id, user.id]);
    await createRevision(transaction, resume.id, restored, "Restored version " + revision.revision_number, timestamp);
    await recordAuditEvent({ action: "resume.version_restored", resourceType: "resume", resourceId: resume.id, userId: user.id, metadata: { revisionNumber: revision.revision_number } }, transaction);
    return { resume: restored, updatedAt: timestamp };
  });
}

export async function getCareerProfile(user: SessionUser): Promise<CareerProfile> {
  const row = await db.get<{ content_json: string }>("SELECT content_json FROM career_profiles WHERE user_id = ? LIMIT 1", [user.id]);
  if (!row) return emptyCareerProfile;
  try {
    return JSON.parse(row.content_json) as CareerProfile;
  } catch {
    return emptyCareerProfile;
  }
}

export async function listCareerProfileSnapshots(user: SessionUser): Promise<CareerProfileSnapshot[]> {
  const rows = await db.all<{ id: string; source: CareerProfileSnapshot["source"]; snapshot_json: string; created_at: string }>([
    "SELECT id, source, snapshot_json, created_at FROM career_profile_snapshots",
    "WHERE user_id = ? ORDER BY created_at DESC LIMIT 24",
  ].join(" "), [user.id]);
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

export async function saveCareerProfile(user: SessionUser, profile: CareerProfile) {
  const timestamp = now();
  await db.transaction(async (transaction) => {
    await transaction.run([
      "INSERT INTO career_profiles (user_id, content_json, created_at, updated_at) VALUES (?, ?, ?, ?)",
      "ON CONFLICT(user_id) DO UPDATE SET content_json = excluded.content_json, updated_at = excluded.updated_at",
    ].join(" "), [user.id, JSON.stringify(profile), timestamp, timestamp]);
    await recordCareerSnapshot(transaction, user, "preferences", {
      headline: profile.headline,
      strengths: profile.strengths,
      roles: profile.preferences.roles,
    }, timestamp);
    await recordAuditEvent({ action: "career_profile.updated", resourceType: "career_profile", resourceId: user.id, userId: user.id }, transaction);
  });
  return { profile, snapshots: await listCareerProfileSnapshots(user), updatedAt: timestamp };
}

export async function createReviewShare(user: SessionUser, resumeId?: string, options: { showContact?: boolean; days?: number; expectedUpdatedAt?: string } = {}) {
  const master = resumeId ? null : await ensureMasterRow(user);
  const token = randomToken(24);
  const expiresAt = new Date(Date.now() + (options.days ?? 7) * 86_400_000).toISOString();
  await db.transaction(async (transaction) => {
    const resume = await ownedResume(user, resumeId || master!.id, transaction, true);
    if (options.expectedUpdatedAt !== undefined && options.expectedUpdatedAt !== resume.updated_at) throw new ResumeSaveConflict();
    const latestRevision = await transaction.get<{ id: string }>("SELECT id FROM resume_revisions WHERE resume_id = ? ORDER BY revision_number DESC LIMIT 1", [resume.id]);
    if (!latestRevision) throw new Error("Save a resume before creating a review link.");
    await transaction.run("INSERT INTO review_shares (id, resume_id, revision_id, token_hash, expires_at, created_at, show_contact) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomToken(16), resume.id, latestRevision.id, hashToken(token), expiresAt, now(), options.showContact ? 1 : 0]);
    await recordAuditEvent({ action: "resume.review_shared", resourceType: "resume", resourceId: resume.id, userId: user.id, metadata: { revisionId: latestRevision.id } }, transaction);
  });
  return token;
}

export async function listReviewShares(user: SessionUser, resumeId: string) {
  await ownedResume(user, resumeId);
  return db.all<{ id: string; created_at: string; expires_at: string | null; show_contact: number }>("SELECT id, created_at, expires_at, show_contact FROM review_shares WHERE resume_id = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC", [resumeId, now()]);
}

export async function revokeReviewShare(user: SessionUser, resumeId: string, shareId: string) {
  await ownedResume(user, resumeId);
  await db.transaction(async (transaction) => {
    const result = await transaction.run("UPDATE review_shares SET expires_at = ? WHERE id = ? AND resume_id = ?", [now(), shareId, resumeId]);
    if (!result.changes) throw new Error("This review link was not found.");
    await recordAuditEvent({ action: "resume.review_revoked", resourceType: "resume", resourceId: resumeId, userId: user.id }, transaction);
  });
}

export async function getReviewByToken(token: string) {
  const share = await db.get<{ share_id: string; content_json: string; show_contact: number }>([
    "SELECT review_shares.id AS share_id, COALESCE(resume_revisions.content_json, resumes.content_json) AS content_json, review_shares.show_contact",
    "FROM review_shares JOIN resumes ON resumes.id = review_shares.resume_id",
    "LEFT JOIN resume_revisions ON resume_revisions.id = review_shares.revision_id",
    "WHERE review_shares.token_hash = ? AND (review_shares.expires_at IS NULL OR review_shares.expires_at > ?) LIMIT 1",
  ].join(" "), [hashToken(token), now()]);
  if (!share) return null;
  const resume = normalizeResumeDocument(JSON.parse(share.content_json) as ResumeDocument);
  return { shareId: share.share_id, resume: share.show_contact ? resume : { ...resume, email: "", phone: "", location: "", website: "", linkedin: "", github: "" } };
}

export async function getReviewComments(shareId: string) {
  return db.all<{ id: string; author_name: string; body: string; created_at: string }>("SELECT id, author_name, body, created_at FROM review_comments WHERE review_share_id = ? ORDER BY created_at ASC", [shareId]);
}

export async function addReviewComment(shareId: string, authorName: string, body: string) {
  const id = randomToken(16);
  const createdAt = now();
  await db.run("INSERT INTO review_comments (id, review_share_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)", [id, shareId, authorName.trim(), body.trim(), createdAt]);
  return { id, author_name: authorName.trim(), body: body.trim(), created_at: createdAt };
}
