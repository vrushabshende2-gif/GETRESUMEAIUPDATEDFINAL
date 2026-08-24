import type { AtsReport, ResumeDocument, ResumeTemplateId } from "@/lib/resume";

export type ResumeTemplate = {
  id: ResumeTemplateId;
  name: string;
  description: string;
  accent: "orange" | "plum" | "aqua";
  supports: readonly ["pdf", "ats"];
};

/**
 * The registry is intentionally data-only. New templates must preserve the
 * canonical ResumeDocument contract and declare ATS-safe export support.
 */
export const resumeTemplates: readonly ResumeTemplate[] = [
  { id: "clarity", name: "Clarity", description: "Balanced, traditional one-column layout.", accent: "orange", supports: ["pdf", "ats"] },
  { id: "signal", name: "Signal", description: "Stronger hierarchy for outcomes-focused roles.", accent: "plum", supports: ["pdf", "ats"] },
  { id: "compact", name: "Compact", description: "Dense but readable for longer experience.", accent: "aqua", supports: ["pdf", "ats"] },
  { id: "classic", name: "Classic", description: "Conservative hierarchy for established professions.", accent: "plum", supports: ["pdf", "ats"] },
  { id: "modern", name: "Modern", description: "Crisp editorial contrast for contemporary teams.", accent: "orange", supports: ["pdf", "ats"] },
];

export function resolveResumeTemplate(id: string | undefined) {
  return resumeTemplates.find((template) => template.id === id) || resumeTemplates[0];
}

export type TemplateRecommendation = {
  templateId: ResumeTemplateId;
  reason: string;
};

/** Selects an ATS-conscious starting point while keeping template choice with the candidate. */
export function recommendResumeTemplate(resume: ResumeDocument, jobDescription: string, report: AtsReport): TemplateRecommendation {
  const conservativeConfidence = report.parsers.find((parser) => parser.profile === "table-sensitive-v1")?.confidence || report.atsCompatibility;
  const roleContext = jobDescription.toLowerCase();
  const evidenceEntries = resume.experience.length + resume.projects.length;
  const bulletCount = resume.experience.reduce((count, role) => count + role.bullets.length, 0) + resume.projects.reduce((count, project) => count + project.bullets.length, 0);

  if (conservativeConfidence < 82) {
    return { templateId: "clarity", reason: "Clarity gives conservative parsers the simplest reading order while you resolve the current parsing warnings." };
  }
  if (/\b(director|head of|vice president|vp|executive|manager|leadership|sales)\b/.test(roleContext) && evidenceEntries >= 2) {
    return { templateId: "classic", reason: "Classic keeps leadership experience and career progression prominent in a conventional, recruiter-friendly hierarchy." };
  }
  if (bulletCount >= 12 && conservativeConfidence >= 90) {
    return { templateId: "compact", reason: "Compact can keep a detailed career history scannable while the parser simulation remains strong." };
  }
  if (/\b(engineer|developer|software|data|security|cloud|technical)\b/.test(roleContext)) {
    return { templateId: "clarity", reason: "Clarity prioritizes a direct skills-to-evidence scan for technical roles and conservative ATS parsers." };
  }
  return { templateId: "signal", reason: "Signal gives outcomes and role context clear hierarchy while retaining an ATS-safe text-first structure." };
}
