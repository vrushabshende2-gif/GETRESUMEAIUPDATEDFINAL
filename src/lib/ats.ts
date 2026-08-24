import type { AtsFinding, AtsParserSimulation, AtsReport, AtsRequirementEvidence, ResumeDocument } from "@/lib/resume";
import { normalizeResumeDocument, roleRequirements } from "@/lib/resume";

/**
 * An explainable compatibility estimator, not a promise about a proprietary
 * employer ATS. It models text extraction, job-requirement evidence, and the
 * quality of the evidence a recruiter will read after parsing.
 */
const scoreVersion = "ats-evidence-v4";
const weakVerbs = /\b(helped|worked on|responsible for|involved in|participated in|various|multiple)\b/i;
const quantityPattern = /(?:\$\s?\d|\b\d+(?:[,.]\d+)?(?:%|\+|x|k|m| million| thousand| users| customers| hours| days| weeks| months)\b)/i;
const resultPattern = /\b(increas(?:e|ed|ing)|improv(?:e|ed|ing)|reduc(?:e|ed|ing)|grew|grow|saved|accelerat(?:e|ed|ing)|launched|delivered|shipped|retained|converted|optimized|streamlined|raised|lowered|decreased|expanded)\b/i;
const actionPattern = /^(?:led|owned|built|created|designed|developed|launched|delivered|drove|managed|implemented|analyzed|partnered|coordinated|optimized|improved|reduced|increased|negotiated|mentored|automated|established|synthesized|defined|scaled|transformed|evaluated|architected|researched|presented)\b/i;

type RequirementDefinition = { name: string; aliases: string[] };
type ExtractedRequirement = RequirementDefinition & { priority: "must" | "preferred"; weight: number };
type CandidateEvidence = { section: string; value: string; source: "skills" | "experience" | "project" | "profile" | "education" | "certification" };

const requirementCatalog: RequirementDefinition[] = [
  { name: "Product management", aliases: ["product management", "product manager", "product strategy", "product roadmap", "roadmapping"] },
  { name: "B2B SaaS", aliases: ["b2b saas", "saas", "enterprise software", "software as a service"] },
  { name: "SQL", aliases: ["sql", "postgres", "postgresql", "bigquery", "snowflake", "mysql"] },
  { name: "Data analysis", aliases: ["data analysis", "data analytics", "analytics", "analysis"] },
  { name: "Cross-functional collaboration", aliases: ["cross functional", "cross-functional", "design and engineering", "engineering and design", "partnering with design", "partnering with engineering"] },
  { name: "Stakeholder management", aliases: ["stakeholder management", "stakeholders", "executive alignment", "executive communication"] },
  { name: "Experimentation", aliases: ["experimentation", "experiment design", "a b test", "a/b test", "ab test", "hypothesis"] },
  { name: "User research", aliases: ["user research", "customer research", "customer discovery", "user interviews", "interview findings"] },
  { name: "Customer onboarding", aliases: ["customer onboarding", "onboarding", "guided setup", "activation"] },
  { name: "Written communication", aliases: ["written communication", "communication", "product briefs", "documentation"] },
  { name: "JavaScript", aliases: ["javascript", "ecmascript"] },
  { name: "TypeScript", aliases: ["typescript"] },
  { name: "React", aliases: ["react", "react.js", "reactjs"] },
  { name: "Next.js", aliases: ["next.js", "nextjs"] },
  { name: "Node.js", aliases: ["node.js", "nodejs"] },
  { name: "Python", aliases: ["python"] },
  { name: "Java", aliases: ["java"] },
  { name: "Cloud platforms", aliases: ["aws", "amazon web services", "azure", "google cloud", "gcp", "cloud platform"] },
  { name: "Docker", aliases: ["docker", "containerization", "containers"] },
  { name: "Kubernetes", aliases: ["kubernetes", "k8s"] },
  { name: "Git", aliases: ["git", "github", "gitlab"] },
  { name: "Agile delivery", aliases: ["agile", "scrum", "kanban", "sprint planning"] },
  { name: "Project management", aliases: ["project management", "program management", "delivery management"] },
  { name: "Salesforce", aliases: ["salesforce", "crm"] },
  { name: "Financial modeling", aliases: ["financial modeling", "financial analysis", "forecasting"] },
  { name: "Machine learning", aliases: ["machine learning", "ml", "predictive modeling"] },
  { name: "Data visualization", aliases: ["tableau", "power bi", "data visualization", "dashboards"] },
  { name: "Security", aliases: ["security", "application security", "cybersecurity", "information security"] },
  { name: "Customer success", aliases: ["customer success", "customer retention", "account management"] },
  { name: "Leadership", aliases: ["people leadership", "team leadership", "managed a team", "led a team"] },
];

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9+#/. ]/g, " ").replace(/\s+/g, " ").trim();
}

function containsPhrase(text: string, phrase: string) {
  const normalizedText = " " + normalize(text) + " ";
  const normalizedPhrase = normalize(phrase);
  return normalizedPhrase.length > 1 && normalizedText.includes(" " + normalizedPhrase + " ");
}

function containsAny(text: string, phrases: string[]) {
  return phrases.some((phrase) => containsPhrase(text, phrase));
}

function clamp(value: number) { return Math.max(0, Math.min(100, Math.round(value))); }

function linesWithPriority(jobDescription: string) {
  let sectionPriority: "must" | "preferred" = "preferred";
  return jobDescription.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const plain = normalize(line.replace(/^[•*\-–]+\s*/, ""));
    if (/\b(must have|required qualifications|requirements|what you will bring|minimum qualifications|essential)\b/.test(plain)) sectionPriority = "must";
    if (/\b(preferred|nice to have|bonus|desired qualifications)\b/.test(plain)) sectionPriority = "preferred";
    const priority: "must" | "preferred" = /\b(must|required|minimum|essential)\b/.test(plain) ? "must" : sectionPriority;
    return { line, priority };
  });
}

function requirementsFor(jobDescription: string): ExtractedRequirement[] {
  const hits = new Map<string, ExtractedRequirement>();
  for (const { line, priority } of linesWithPriority(jobDescription)) {
    for (const definition of requirementCatalog) {
      if (!containsAny(line, definition.aliases)) continue;
      const previous = hits.get(definition.name);
      const nextPriority = previous?.priority === "must" || priority === "must" ? "must" : "preferred";
      hits.set(definition.name, { ...definition, priority: nextPriority, weight: nextPriority === "must" ? 2 : 1 });
    }
  }
  if (hits.size) return [...hits.values()].slice(0, 14);
  return roleRequirements.map((name) => {
    const known = requirementCatalog.find((item) => normalize(item.name) === normalize(name));
    return { ...(known || { name, aliases: [name] }), priority: "must" as const, weight: 2 };
  });
}

function candidateEvidence(resume: ResumeDocument): CandidateEvidence[] {
  return [
    { section: "Profile", value: resume.summary, source: "profile" as const },
    { section: "Headline", value: resume.title, source: "profile" as const },
    ...resume.skills.map((skill) => ({ section: "Skills", value: skill, source: "skills" as const })),
    ...resume.experience.flatMap((role) => [
      { section: "Experience · " + role.company, value: role.role, source: "experience" as const },
      ...role.bullets.map((bullet) => ({ section: "Experience · " + role.company, value: bullet.text, source: "experience" as const })),
    ]),
    ...resume.projects.flatMap((project) => [
      { section: "Project · " + project.name, value: project.description, source: "project" as const },
      ...project.bullets.map((bullet) => ({ section: "Project · " + project.name, value: bullet.text, source: "project" as const })),
    ]),
    ...resume.education.map((item) => ({ section: "Education", value: item.degree + " " + item.school, source: "education" as const })),
    ...resume.certifications.map((item) => ({ section: "Certification", value: item.name + " " + item.issuer, source: "certification" as const })),
  ].filter((entry) => entry.value.trim());
}

function requirementEvidence(requirement: ExtractedRequirement, resume: ResumeDocument): AtsRequirementEvidence & { score: number } {
  const matches = candidateEvidence(resume).flatMap((entry) => {
    const canonical = containsPhrase(entry.value, requirement.name);
    const alias = !canonical && containsAny(entry.value, requirement.aliases);
    if (!canonical && !alias) return [];
    const entryType: AtsRequirementEvidence["matchType"] = canonical ? "exact" : entry.source === "skills" ? "equivalent" : "contextual";
    return [{ matchType: entryType, section: entry.section, excerpt: entry.value.length > 180 ? entry.value.slice(0, 177) + "…" : entry.value }];
  });
  const rankFor = (value: AtsRequirementEvidence["matchType"]) => value === "exact" ? 3 : value === "equivalent" ? 2 : value === "contextual" ? 1 : 0;
  const best = matches.reduce<{ matchType: AtsRequirementEvidence["matchType"]; section: string; excerpt: string }>((current, item) => rankFor(item.matchType) > rankFor(current.matchType) ? item : current, { matchType: "missing", section: "", excerpt: "" });
  const matchType = best.matchType;
  const evidence = matches.map((item) => ({ section: item.section, excerpt: item.excerpt })).slice(0, 3);
  const score = matchType === "exact" ? 1 : matchType === "equivalent" ? .84 : matchType === "contextual" ? .66 : 0;
  return { requirement: requirement.name, status: score ? "matched" : "missing", priority: requirement.priority, weight: requirement.weight, matchType, evidence, score };
}

function simulateParser(resume: ResumeDocument): AtsParserSimulation {
  const parsedSections: string[] = [];
  const warnings: AtsParserSimulation["warnings"] = [];
  if (resume.name.trim() && resume.email.trim() && resume.phone.trim() && resume.location.trim()) parsedSections.push("Contact details");
  else warnings.push({ code: "contact-incomplete", severity: "critical", message: "A parser may not find complete contact details. Add name, email, mobile number, and location in the protected profile card." });
  if (resume.summary.trim()) parsedSections.push("Profile");
  else warnings.push({ code: "profile-empty", severity: "warning", message: "Add a short profile so a recruiter and parser have role context before work history." });
  if (resume.experience.length && resume.experience.every((role) => role.role.trim() && role.company.trim() && role.dates.trim())) parsedSections.push("Experience");
  else warnings.push({ code: "experience-incomplete", severity: "critical", message: "Each work entry needs a title, employer, and dates for reliable extraction." });
  if (resume.skills.filter(Boolean).length) parsedSections.push("Skills");
  else warnings.push({ code: "skills-empty", severity: "warning", message: "Use a simple skills list instead of relying only on prose." });
  if (resume.education.length) parsedSections.push("Education");
  else warnings.push({ code: "education-empty", severity: "warning", message: "Add education or remove the empty section from the final document." });
  if (!resume.experience.flatMap((role) => role.bullets).length) warnings.push({ code: "experience-no-bullets", severity: "warning", message: "Bullets make accomplishments easier for parsers and people to segment." });
  const confidence = Math.max(30, 100 - warnings.reduce((sum, warning) => sum + (warning.severity === "critical" ? 22 : 7), 0));
  return { profile: "standard-ats-v1", label: "Standard text extraction", confidence, parsedSections, warnings };
}

function simulateParsers(resume: ResumeDocument) {
  const standard = simulateParser(resume);
  const tableWarnings = [...standard.warnings];
  const headerWarnings = [...standard.warnings];
  let tablePenalty = 0;
  let headerPenalty = 0;
  if (resume.templateId === "compact") {
    tableWarnings.push({ code: "dense-content", severity: "warning", message: "This compact layout is text-based, but a conservative parser may segment dense entries less consistently." });
    tablePenalty += 7;
  }
  if ([resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.website].filter(Boolean).length > 5) {
    tableWarnings.push({ code: "contact-density", severity: "warning", message: "A long contact line can reduce parser confidence. Keep only relevant links and use clear URLs." });
    tablePenalty += 5;
  }
  if (resume.templateId === "modern") {
    headerWarnings.push({ code: "decorative-header", severity: "warning", message: "This template is still text-first, but conservative parsers can read decorative hierarchy less consistently." });
    headerPenalty += 6;
  }
  return [
    standard,
    { profile: "table-sensitive-v1" as const, label: "Conservative layout parser", confidence: Math.max(30, standard.confidence - tablePenalty), parsedSections: standard.parsedSections, warnings: tableWarnings },
    { profile: "header-sensitive-v1" as const, label: "Header-sensitive parser", confidence: Math.max(30, standard.confidence - headerPenalty), parsedSections: standard.parsedSections, warnings: headerWarnings },
  ];
}

function scoringProfileFor(jobDescription: string): AtsReport["scoringProfile"] {
  const normalized = normalize(jobDescription);
  if (/\b(engineer|engineering|developer|data|sql|technical|software|cloud|security)\b/.test(normalized)) {
    return { id: "technical", label: "Technical role weighting", weights: { coverage: .40, impact: .19, writing: .11, structure: .14, format: .16 } };
  }
  if (/\b(lead|leader|director|manager|sales|revenue|strategy|executive)\b/.test(normalized)) {
    return { id: "leadership", label: "Leadership & outcomes weighting", weights: { coverage: .31, impact: .28, writing: .14, structure: .15, format: .12 } };
  }
  return { id: "general", label: "Job-specific weighting", weights: { coverage: .35, impact: .21, writing: .15, structure: .15, format: .14 } };
}

function bulletEvidenceScore(bullet: string) {
  const clean = bullet.trim();
  if (!clean) return 0;
  const activeAction = actionPattern.test(clean) ? 30 : 8;
  const scope = /\b(for|across|with|through|within|on|by|from)\b/i.test(clean) && clean.split(/\s+/).length >= 9 ? 24 : 8;
  const outcome = resultPattern.test(clean) ? 28 : 5;
  const measurement = quantityPattern.test(clean) ? 18 : 0;
  return activeAction + scope + outcome + measurement;
}

function evidenceAndImpact(resume: ResumeDocument) {
  const bullets = [...resume.experience.flatMap((role) => role.bullets.map((bullet) => bullet.text)), ...resume.projects.flatMap((project) => project.bullets.map((bullet) => bullet.text))].filter(Boolean);
  if (!bullets.length) return { impact: 0, abcComplete: 0, quantified: 0, bullets };
  const scores = bullets.map(bulletEvidenceScore);
  const abcComplete = bullets.filter((bullet) => actionPattern.test(bullet) && resultPattern.test(bullet)).length;
  const quantified = bullets.filter((bullet) => quantityPattern.test(bullet)).length;
  return { impact: clamp(scores.reduce((sum, score) => sum + score, 0) / scores.length), abcComplete, quantified, bullets };
}

function writingScore(bullets: string[]) {
  if (!bullets.length) return 35;
  const strongStarts = bullets.filter((bullet) => actionPattern.test(bullet)).length / bullets.length;
  const concise = bullets.filter((bullet) => {
    const count = bullet.trim().split(/\s+/).filter(Boolean).length;
    return count >= 8 && count <= 42;
  }).length / bullets.length;
  const weak = bullets.filter((bullet) => weakVerbs.test(bullet)).length / bullets.length;
  return clamp(54 + strongStarts * 24 + concise * 16 - weak * 28);
}

function structureScore(resume: ResumeDocument) {
  const contact = Number(Boolean(resume.name.trim() && resume.email.trim() && resume.phone.trim() && resume.location.trim())) * 28;
  const coreSections = [resume.summary, resume.skills.length ? "skills" : "", resume.experience.length ? "experience" : "", resume.education.length ? "education" : ""].filter(Boolean).length * 16;
  const datedEntries = resume.experience.length && resume.experience.every((role) => role.dates.trim() && role.role.trim() && role.company.trim()) ? 8 : 0;
  return clamp(contact + coreSections + datedEntries);
}

export function analyzeResume(sourceResume: ResumeDocument, jobDescription: string): AtsReport {
  const resume = normalizeResumeDocument(sourceResume);
  const extractedRequirements = requirementsFor(jobDescription);
  const scoredRequirements = extractedRequirements.map((requirement) => requirementEvidence(requirement, resume));
  const requirements = scoredRequirements.map((requirement) => ({
    requirement: requirement.requirement,
    status: requirement.status,
    priority: requirement.priority,
    matchType: requirement.matchType,
    weight: requirement.weight,
    evidence: requirement.evidence,
  }));
  const matched = requirements.filter((item) => item.status === "matched").map((item) => item.requirement);
  const missing = requirements.filter((item) => item.status === "missing").map((item) => item.requirement);
  const totalWeight = scoredRequirements.reduce((sum, requirement) => sum + requirement.weight, 0) || 1;
  const coverage = clamp(scoredRequirements.reduce((sum, requirement) => sum + requirement.score * requirement.weight, 0) / totalWeight * 100);
  const impactData = evidenceAndImpact(resume);
  const impact = impactData.impact;
  const writing = writingScore(impactData.bullets);
  const structure = structureScore(resume);
  const parsers = simulateParsers(resume);
  const parser = parsers[0];
  const format = clamp(parsers.reduce((sum, item) => sum + item.confidence, 0) / parsers.length);
  const scoringProfile = scoringProfileFor(jobDescription);
  const overall = clamp(coverage * scoringProfile.weights.coverage + impact * scoringProfile.weights.impact + writing * scoringProfile.weights.writing + structure * scoringProfile.weights.structure + format * scoringProfile.weights.format);
  const atsCompatibility = clamp(format * .58 + structure * .42);
  const jobMatch = coverage;
  const evidenceQuality = clamp(impact * .65 + writing * .35);
  const mustMisses = requirements.filter((item) => item.status === "missing" && item.priority === "must");

  const findings: AtsFinding[] = [
    { id: "coverage", category: "coverage", severity: mustMisses.length ? "warning" : "good", title: mustMisses.length ? String(mustMisses.length) + " must-have signal" + (mustMisses.length === 1 ? " needs evidence" : "s need evidence") : "Required role signals have evidence", detail: missing.length ? "The draft does not clearly support " + missing.slice(0, 4).join(", ") + ". Add only claims your experience can prove." : "The resume contains literal or equivalent evidence for the extracted role requirements.", scoreImpact: Math.max(0, 100 - coverage) },
    { id: "impact", category: "impact", severity: impactData.abcComplete < Math.min(2, impactData.bullets.length) ? "warning" : "good", title: impactData.abcComplete < Math.min(2, impactData.bullets.length) ? "Strengthen bullets with the ABC pattern" : "Bullets demonstrate action and outcomes", detail: "ABC means an action verb, business context or scope, and a verified result. " + String(impactData.quantified) + " bullet" + (impactData.quantified === 1 ? " has" : "s have") + " a confirmed measurement.", scoreImpact: Math.max(0, 100 - impact) },
    { id: "structure", category: "structure", severity: structure >= 92 ? "good" : "critical", title: structure >= 92 ? "Core sections and contact details are structured" : "A core ATS section is incomplete", detail: structure >= 92 ? "Contact details, experience, skills, education, and a profile are in a conventional reading order." : "Complete the protected contact card and standard resume sections before exporting.", scoreImpact: Math.max(0, 100 - structure) },
    { id: "writing", category: "writing", severity: writing >= 78 ? "good" : "warning", title: writing >= 78 ? "Writing is concise and active" : "Make bullet openings more direct", detail: writing >= 78 ? "Most bullets begin with a specific action and stay within a scannable length." : "Start bullets with a specific verb and avoid vague phrases such as 'responsible for' or 'worked on'.", scoreImpact: Math.max(0, 100 - writing) },
    ...parser.warnings.slice(0, 2).map((warning): AtsFinding => ({ id: "parser-" + warning.code, category: "format", severity: warning.severity, title: "Parser simulation: " + warning.code.replace(/-/g, " "), detail: warning.message, scoreImpact: warning.severity === "critical" ? 16 : 7 })),
  ];

  return {
    overall, atsCompatibility, jobMatch, evidenceQuality,
    categories: [
      { key: "coverage", label: "Job requirement evidence", value: coverage },
      { key: "impact", label: "ABC impact evidence", value: impact },
      { key: "writing", label: "Active writing", value: writing },
      { key: "structure", label: "Resume structure", value: structure },
      { key: "format", label: "Parsing safety", value: format },
    ],
    matched, missing, findings, requirements, parser, parsers, scoringProfile, scoreVersion,
  };
}
