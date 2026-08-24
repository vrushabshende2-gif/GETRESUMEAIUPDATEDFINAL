import { defaultResumeSectionOrder, type ResumeDocument, type ResumeSectionId } from "@/lib/resume";

export type GeneratedResumeDraft = {
  summary: string;
  bullets: { id: string; text: string }[];
};

export type CareerStrategy = {
  positioningSummary: string;
  emphasize: string[];
  deemphasize: string[];
  gapLanguage: string[];
};

export type InterviewPrep = {
  questions: { type: "behavioral" | "technical"; question: string; reason: string; evidenceToUse: string }[];
  practiceNote: string;
};

export type InterviewAnswerFeedback = {
  verdict: "ready" | "needs_detail" | "needs_evidence";
  strengths: string[];
  improvements: string[];
  suggestedStructure: string[];
};

export type JobDescriptionFeedback = {
  summary: string;
  strengths: string[];
  improvements: string[];
  requirementsToClarify: string[];
};

export type ResumeAssistantDraft = Pick<ResumeDocument, "templateId" | "title" | "summary" | "skills" | "experience" | "projects" | "education" | "certifications" | "sectionOrder" | "locale">;

export type ResumeAssistantProposal = {
  message: string;
  changes: string[];
  draft: ResumeAssistantDraft;
};

export function isResumeDocument(value: unknown): value is ResumeDocument {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ResumeDocument>;
  return typeof candidate.summary === "string"
    && typeof candidate.title === "string"
    && Array.isArray(candidate.skills)
    && Array.isArray(candidate.experience)
    && candidate.experience.every((role) => role && Array.isArray(role.bullets));
}

export function sanitizeDraft(value: unknown, resume: ResumeDocument): GeneratedResumeDraft {
  if (!value || typeof value !== "object") throw new Error("The AI response did not contain a resume draft.");
  const candidate = value as { summary?: unknown; bullets?: unknown };
  if (typeof candidate.summary !== "string" || candidate.summary.trim().length < 40 || candidate.summary.length > 1200) {
    throw new Error("The AI response contains an invalid professional summary.");
  }
  if (!Array.isArray(candidate.bullets)) throw new Error("The AI response contains invalid experience bullets.");

  const allowedIds = new Set(resume.experience.flatMap((role) => role.bullets.map((bullet) => bullet.id)));
  const bullets = candidate.bullets.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const bullet = item as { id?: unknown; text?: unknown };
    if (typeof bullet.id !== "string" || typeof bullet.text !== "string" || !allowedIds.has(bullet.id)) return [];
    const text = bullet.text.trim();
    return text.length >= 20 && text.length <= 420 ? [{ id: bullet.id, text }] : [];
  });

  return { summary: candidate.summary.trim(), bullets };
}

function shortTextList(value: unknown, maximum: number) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string")
    .map((item) => item.trim()).filter((item) => item.length >= 8 && item.length <= 360).slice(0, maximum);
}

export function sanitizeCareerStrategy(value: unknown): CareerStrategy {
  if (!value || typeof value !== "object") throw new Error("The AI response did not contain a career strategy.");
  const candidate = value as Partial<CareerStrategy>;
  if (typeof candidate.positioningSummary !== "string" || candidate.positioningSummary.trim().length < 40 || candidate.positioningSummary.length > 1000) {
    throw new Error("The AI response contains an invalid positioning summary.");
  }
  return {
    positioningSummary: candidate.positioningSummary.trim(),
    emphasize: shortTextList(candidate.emphasize, 5),
    deemphasize: shortTextList(candidate.deemphasize, 5),
    gapLanguage: shortTextList(candidate.gapLanguage, 4),
  };
}

export function sanitizeInterviewPrep(value: unknown): InterviewPrep {
  if (!value || typeof value !== "object") throw new Error("The AI response did not contain interview preparation.");
  const candidate = value as { questions?: unknown; practiceNote?: unknown };
  if (typeof candidate.practiceNote !== "string" || candidate.practiceNote.trim().length < 20 || candidate.practiceNote.length > 700 || !Array.isArray(candidate.questions)) {
    throw new Error("The AI response contains invalid interview preparation.");
  }
  const questions = candidate.questions.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const question = item as { type?: unknown; question?: unknown; reason?: unknown; evidenceToUse?: unknown };
    if ((question.type !== "behavioral" && question.type !== "technical") || typeof question.question !== "string" || typeof question.reason !== "string" || typeof question.evidenceToUse !== "string") return [];
    const values = [question.question.trim(), question.reason.trim(), question.evidenceToUse.trim()];
    const type: InterviewPrep["questions"][number]["type"] = question.type;
    return values.every((value) => value.length >= 12 && value.length <= 700) ? [{ type, question: values[0], reason: values[1], evidenceToUse: values[2] }] : [];
  }).slice(0, 6);
  if (questions.length < 3) throw new Error("The AI response did not contain enough usable interview questions.");
  return { questions, practiceNote: candidate.practiceNote.trim() };
}

export function sanitizeInterviewAnswerFeedback(value: unknown): InterviewAnswerFeedback {
  if (!value || typeof value !== "object") throw new Error("The AI response did not contain answer feedback.");
  const candidate = value as Partial<InterviewAnswerFeedback>;
  const verdict = candidate.verdict;
  if (verdict !== "ready" && verdict !== "needs_detail" && verdict !== "needs_evidence") {
    throw new Error("The AI response contains an invalid answer-feedback verdict.");
  }
  const strengths = shortTextList(candidate.strengths, 4);
  const improvements = shortTextList(candidate.improvements, 4);
  const suggestedStructure = shortTextList(candidate.suggestedStructure, 4);
  if (!strengths.length && !improvements.length) throw new Error("The AI response did not contain usable answer feedback.");
  return { verdict, strengths, improvements, suggestedStructure };
}

export function sanitizeJobDescriptionFeedback(value: unknown): JobDescriptionFeedback {
  if (!value || typeof value !== "object") throw new Error("The AI response did not contain job-description feedback.");
  const candidate = value as Partial<JobDescriptionFeedback>;
  if (typeof candidate.summary !== "string" || candidate.summary.trim().length < 30 || candidate.summary.length > 900) {
    throw new Error("The AI response contains an invalid job-feedback summary.");
  }
  return {
    summary: candidate.summary.trim(),
    strengths: shortTextList(candidate.strengths, 5),
    improvements: shortTextList(candidate.improvements, 6),
    requirementsToClarify: shortTextList(candidate.requirementsToClarify, 5),
  };
}

function plainText(value: unknown, label: string, maximum: number, minimum = 0) {
  if (typeof value !== "string") throw new Error("The AI response contains an invalid " + label + ".");
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length < minimum || text.length > maximum) throw new Error("The AI response contains an invalid " + label + ".");
  return text;
}

function stableAssistantId(value: unknown, prefix: string, index: number, used: Set<string>, allowed: Set<string>) {
  const requested = typeof value === "string" ? value.trim() : "";
  if (requested && allowed.has(requested) && !used.has(requested)) { used.add(requested); return requested; }
  let candidate = prefix + "-assistant-" + String(index + 1);
  let suffix = 1;
  while (used.has(candidate)) candidate = prefix + "-assistant-" + String(index + 1) + "-" + String(++suffix);
  used.add(candidate);
  return candidate;
}

/** Validates a Gemini proposal before it can be stored or applied. Identity/contact fields are never part of this contract. */
export function sanitizeResumeAssistantProposal(value: unknown, source: ResumeDocument): ResumeAssistantProposal {
  if (!value || typeof value !== "object") throw new Error("The AI response did not contain an assistant proposal.");
  const candidate = value as { message?: unknown; changes?: unknown; draft?: unknown };
  if (!candidate.draft || typeof candidate.draft !== "object") throw new Error("The AI response did not contain an editable resume draft.");
  const draft = candidate.draft as Record<string, unknown>;
  const usedExperienceIds = new Set<string>();
  const sourceExperienceIds = new Set(source.experience.map((item) => item.id));
  const sourceBulletIds = new Set(source.experience.flatMap((item) => item.bullets.map((bullet) => bullet.id)));
  const experience = Array.isArray(draft.experience) ? draft.experience.slice(0, 18).map((item, index) => {
    if (!item || typeof item !== "object") throw new Error("The AI response contains an invalid experience entry.");
    const entry = item as Record<string, unknown>;
    const bullets = Array.isArray(entry.bullets) ? entry.bullets.slice(0, 12).map((bullet, bulletIndex) => {
      if (!bullet || typeof bullet !== "object") throw new Error("The AI response contains an invalid experience bullet.");
      const itemBullet = bullet as Record<string, unknown>;
      return { id: stableAssistantId(itemBullet.id, "bullet", index * 20 + bulletIndex, usedExperienceIds, sourceBulletIds), text: plainText(itemBullet.text, "experience bullet", 420, 12), evidenceIds: [] };
    }) : [];
    return {
      id: stableAssistantId(entry.id, "experience", index, usedExperienceIds, sourceExperienceIds),
      company: plainText(entry.company, "employer", 120, 1),
      role: plainText(entry.role, "role", 120, 1),
      dates: plainText(entry.dates, "experience dates", 80, 1),
      location: plainText(entry.location, "experience location", 120),
      bullets,
    };
  }) : null;
  if (!experience) throw new Error("The AI response contains invalid experience entries.");

  const usedProjectIds = new Set<string>();
  const sourceProjectIds = new Set(source.projects.map((item) => item.id));
  const usedProjectBulletIds = new Set<string>();
  const sourceProjectBulletIds = new Set(source.projects.flatMap((item) => item.bullets.map((bullet) => bullet.id)));
  const projects = Array.isArray(draft.projects) ? draft.projects.slice(0, 12).map((item, index) => {
    if (!item || typeof item !== "object") throw new Error("The AI response contains an invalid project entry.");
    const entry = item as Record<string, unknown>;
    const bullets = Array.isArray(entry.bullets) ? entry.bullets.slice(0, 10).map((bullet, bulletIndex) => {
      if (!bullet || typeof bullet !== "object") throw new Error("The AI response contains an invalid project bullet.");
      const itemBullet = bullet as Record<string, unknown>;
      return { id: stableAssistantId(itemBullet.id, "project-bullet", index * 20 + bulletIndex, usedProjectBulletIds, sourceProjectBulletIds), text: plainText(itemBullet.text, "project bullet", 420, 12), evidenceIds: [] };
    }) : [];
    return {
      id: stableAssistantId(entry.id, "project", index, usedProjectIds, sourceProjectIds),
      name: plainText(entry.name, "project name", 140, 1),
      dates: plainText(entry.dates, "project dates", 80),
      link: plainText(entry.link, "project link", 240),
      description: plainText(entry.description, "project description", 700),
      bullets,
    };
  }) : null;
  if (!projects) throw new Error("The AI response contains invalid project entries.");

  const education = Array.isArray(draft.education) ? draft.education.slice(0, 10).map((item) => {
    if (!item || typeof item !== "object") throw new Error("The AI response contains an invalid education entry.");
    const entry = item as Record<string, unknown>;
    return { school: plainText(entry.school, "institution", 180, 1), degree: plainText(entry.degree, "degree", 160, 1), dates: plainText(entry.dates, "education dates", 80) };
  }) : null;
  if (!education) throw new Error("The AI response contains invalid education entries.");

  const usedCertificationIds = new Set<string>();
  const sourceCertificationIds = new Set(source.certifications.map((item) => item.id));
  const certifications = Array.isArray(draft.certifications) ? draft.certifications.slice(0, 15).map((item, index) => {
    if (!item || typeof item !== "object") throw new Error("The AI response contains an invalid certification entry.");
    const entry = item as Record<string, unknown>;
    return {
      id: stableAssistantId(entry.id, "certification", index, usedCertificationIds, sourceCertificationIds),
      name: plainText(entry.name, "certification", 180, 1),
      issuer: plainText(entry.issuer, "certification issuer", 180),
      date: plainText(entry.date, "certification date", 80),
      credentialId: plainText(entry.credentialId, "credential id", 160),
      url: plainText(entry.url, "credential link", 240),
    };
  }) : null;
  if (!certifications) throw new Error("The AI response contains invalid certification entries.");

  const skills = Array.isArray(draft.skills) ? [...new Set(draft.skills.map((skill) => plainText(skill, "skill", 80, 1)))].slice(0, 60) : null;
  if (!skills) throw new Error("The AI response contains invalid skills.");
  const requestedOrder = Array.isArray(draft.sectionOrder) ? draft.sectionOrder.filter((item): item is ResumeSectionId => typeof item === "string" && (defaultResumeSectionOrder as string[]).includes(item)) : [];
  const sectionOrder = [...requestedOrder, ...defaultResumeSectionOrder.filter((section) => !requestedOrder.includes(section))];
  const templateId = ["clarity", "signal", "compact", "classic", "modern"].includes(String(draft.templateId)) ? String(draft.templateId) as ResumeDocument["templateId"] : source.templateId;
  const locale = /^[a-z]{2,3}-[A-Z]{2}$/.test(String(draft.locale)) ? String(draft.locale) : source.locale;
  return {
    message: plainText(candidate.message, "assistant message", 900, 2),
    changes: shortTextList(candidate.changes, 8),
    draft: {
      templateId,
      title: plainText(draft.title, "headline", 140, 1),
      summary: plainText(draft.summary, "summary", 1200),
      skills,
      experience,
      projects,
      education,
      certifications,
      sectionOrder,
      locale,
    },
  };
}
