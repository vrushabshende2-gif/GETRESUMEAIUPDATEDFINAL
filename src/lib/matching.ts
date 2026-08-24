import { normalizeResumeDocument, type ResumeDocument } from "@/lib/resume";

type MatchConcept = { id: string; label: string; terms: string[] };

const concepts: MatchConcept[] = [
  { id: "leadership", label: "cross-functional leadership", terms: ["lead", "led", "leadership", "manage", "managed", "manager", "cross functional", "cross-functional", "cross department", "cross-department", "stakeholder"] },
  { id: "analysis", label: "data analysis", terms: ["sql", "analytics", "analysis", "data", "insight", "metrics", "measurement"] },
  { id: "experimentation", label: "experimentation", terms: ["experiment", "experimentation", "a b test", "ab test", "hypothesis", "test and learn"] },
  { id: "research", label: "customer research", terms: ["user research", "customer research", "customer discovery", "interview", "qualitative", "usability"] },
  { id: "product", label: "product delivery", terms: ["product", "roadmap", "prioritize", "prioritization", "launch", "shipping", "ship"] },
  { id: "growth", label: "growth and activation", terms: ["activation", "onboarding", "retention", "growth", "acquisition", "conversion"] },
  { id: "software", label: "software delivery", terms: ["engineering", "software", "developer", "platform", "api", "cloud", "technical"] },
  { id: "communication", label: "written communication", terms: ["communication", "written", "present", "narrative", "documentation", "influence"] },
];

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9+# ]/g, " ").replace(/\s+/g, " ").trim();
}

function containsConcept(text: string, concept: MatchConcept) {
  return concept.terms.some((term) => text.includes(normalize(term)));
}

function resumeText(resume: ResumeDocument) {
  const normalized = normalizeResumeDocument(resume);
  return normalize([
    normalized.title,
    normalized.summary,
    normalized.skills.join(" "),
    ...normalized.experience.flatMap((role) => [role.role, role.company, ...role.bullets.map((bullet) => bullet.text)]),
    ...normalized.projects.flatMap((project) => [project.name, project.description, ...project.bullets.map((bullet) => bullet.text)]),
    ...normalized.certifications.flatMap((certification) => [certification.name, certification.issuer]),
  ].join(" "));
}

export type SemanticMatch = { score: number; matchedConcepts: string[]; missingConcepts: string[] };

/**
 * Explainable concept matching recognizes equivalent expressions such as
 * "managed cross-departmental team" and "led cross-functional squad".
 * It intentionally remains deterministic until a candidate explicitly opts
 * into any future embedding-based matching provider.
 */
export function semanticMatch(resume: ResumeDocument, jobDescription: string): SemanticMatch {
  const job = normalize(jobDescription);
  const evidence = resumeText(resume);
  const relevant = concepts.filter((concept) => containsConcept(job, concept));
  const target = relevant.length ? relevant : concepts.slice(0, 4);
  const matched = target.filter((concept) => containsConcept(evidence, concept));
  return {
    score: Math.round((matched.length / target.length) * 100),
    matchedConcepts: matched.map((concept) => concept.label),
    missingConcepts: target.filter((concept) => !matched.includes(concept)).map((concept) => concept.label),
  };
}
