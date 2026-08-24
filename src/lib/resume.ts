export type ResumeBullet = {
  id: string;
  text: string;
  evidenceIds: string[];
};

export type Experience = {
  id: string;
  company: string;
  role: string;
  dates: string;
  location: string;
  bullets: ResumeBullet[];
};

export type ResumeProject = {
  id: string;
  name: string;
  dates: string;
  link: string;
  description: string;
  bullets: ResumeBullet[];
};

export type ResumeCertification = {
  id: string;
  name: string;
  issuer: string;
  date: string;
  credentialId: string;
  url: string;
};

export type ResumeSectionId = "summary" | "experience" | "projects" | "skills" | "education" | "certifications";

export const defaultResumeSectionOrder: ResumeSectionId[] = ["summary", "experience", "projects", "skills", "education", "certifications"];

export type ResumeDocument = {
  id: string;
  templateId?: ResumeTemplateId;
  name: string;
  title: string;
  email: string;
  location: string;
  phone: string;
  website: string;
  linkedin: string;
  github: string;
  summary: string;
  skills: string[];
  experience: Experience[];
  projects: ResumeProject[];
  education: { school: string; degree: string; dates: string }[];
  certifications: ResumeCertification[];
  sectionOrder: ResumeSectionId[];
  locale: string;
};

export type ResumeTemplateId = "clarity" | "signal" | "compact" | "classic" | "modern";

export type AtsFinding = {
  id: string;
  category: "coverage" | "impact" | "writing" | "structure" | "format";
  severity: "good" | "warning" | "critical";
  title: string;
  detail: string;
  scoreImpact: number;
};

export type AtsReport = {
  overall: number;
  atsCompatibility: number;
  jobMatch: number;
  evidenceQuality: number;
  categories: { key: AtsFinding["category"]; label: string; value: number }[];
  matched: string[];
  missing: string[];
  findings: AtsFinding[];
  requirements: AtsRequirementEvidence[];
  parser: AtsParserSimulation;
  parsers: AtsParserSimulation[];
  scoringProfile: { id: "technical" | "leadership" | "general"; label: string; weights: Record<AtsFinding["category"], number> };
  scoreVersion: string;
};

export type AtsRequirementEvidence = {
  requirement: string;
  status: "matched" | "missing";
  priority: "must" | "preferred";
  matchType: "exact" | "equivalent" | "contextual" | "missing";
  weight: number;
  evidence: { section: string; excerpt: string }[];
};

export type AtsParserSimulation = {
  profile: "standard-ats-v1" | "table-sensitive-v1" | "header-sensitive-v1";
  label: string;
  confidence: number;
  parsedSections: string[];
  warnings: { code: string; severity: "warning" | "critical"; message: string }[];
};

export const sampleJobDescription = [
  "Senior Product Manager — Growth",
  "",
  "We are looking for a product leader to own activation and retention initiatives across our B2B SaaS platform. You will partner with design, engineering, data, and go-to-market teams to identify customer problems, define experiments, and ship measurable improvements.",
  "",
  "What you will bring",
  "• 4+ years in product management for a SaaS product",
  "• Strong SQL and data analysis skills",
  "• Experience leading cross-functional teams and stakeholder management",
  "• Familiarity with experimentation, user research, and customer onboarding",
  "• Clear written communication and an outcomes-first mindset",
].join("\n");

export const sampleResume: ResumeDocument = {
  id: "resume-master",
  templateId: "clarity",
  name: "Maya Kapur",
  title: "Product Manager",
  email: "maya.kapur@email.com",
  phone: "+91 98765 43210",
  location: "Bengaluru, India",
  website: "mayakapur.dev",
  linkedin: "linkedin.com/in/mayakapur",
  github: "github.com/mayakapur",
  summary:
    "Product manager with 5 years of experience building B2B SaaS workflows that help teams move from insight to action. I combine customer research, product analytics, and close partnership with design and engineering to deliver useful, measurable product change.",
  skills: ["Product strategy", "SQL", "Experiment design", "User research", "Roadmapping", "Stakeholder management", "Amplitude", "Figma"],
  experience: [
    {
      id: "arcade",
      company: "Arcade Cloud",
      role: "Product Manager",
      dates: "2022 — Present",
      location: "Bengaluru, India",
      bullets: [
        { id: "a1", evidenceIds: ["ev-1"], text: "Owned the onboarding roadmap for a B2B analytics platform, partnering with design and engineering to ship a new guided setup experience." },
        { id: "a2", evidenceIds: ["ev-2"], text: "Designed and evaluated activation experiments using SQL and Amplitude, improving first-week activation by 32%." },
        { id: "a3", evidenceIds: ["ev-3"], text: "Led weekly customer discovery with sales and success teams, turning recurring friction into a prioritized quarterly roadmap." },
      ],
    },
    {
      id: "nook",
      company: "Nook Health",
      role: "Associate Product Manager",
      dates: "2020 — 2022",
      location: "Remote",
      bullets: [
        { id: "n1", evidenceIds: ["ev-4"], text: "Launched a scheduling workflow used by 1,200+ care coordinators, reducing manual follow-up time for the operations team." },
        { id: "n2", evidenceIds: ["ev-5"], text: "Synthesized interview findings and support requests into product briefs for patient-facing improvements." },
      ],
    },
  ],
  projects: [
    {
      id: "project-growth",
      name: "Activation measurement framework",
      dates: "2023",
      link: "",
      description: "Defined a reusable experiment-readiness approach for product teams.",
      bullets: [{ id: "p1", evidenceIds: ["ev-6"], text: "Created a shared activation taxonomy that made experiment outcomes comparable across onboarding initiatives." }],
    },
  ],
  education: [{ school: "National Institute of Technology", degree: "B.Tech, Information Technology", dates: "2016 — 2020" }],
  certifications: [],
  sectionOrder: defaultResumeSectionOrder,
  locale: "en-IN",
};

/** Normalizes legacy records so new sections can be introduced without breaking saved resumes. */
export function normalizeResumeDocument(value: ResumeDocument): ResumeDocument {
  const permitted = new Set<ResumeSectionId>(defaultResumeSectionOrder);
  const requestedOrder = Array.isArray(value.sectionOrder) ? value.sectionOrder.filter((section): section is ResumeSectionId => permitted.has(section)) : [];
  const sectionOrder = [...requestedOrder, ...defaultResumeSectionOrder.filter((section) => !requestedOrder.includes(section))];
  return {
    ...value,
    templateId: value.templateId || "clarity",
    projects: Array.isArray(value.projects) ? value.projects : [],
    certifications: Array.isArray(value.certifications) ? value.certifications : [],
    linkedin: typeof value.linkedin === "string" ? value.linkedin : "",
    github: typeof value.github === "string" ? value.github : "",
    sectionOrder,
    locale: typeof value.locale === "string" && value.locale.trim() ? value.locale : "en-IN",
  };
}

export const roleRequirements = ["B2B SaaS", "SQL", "cross-functional", "stakeholder management", "experimentation", "user research", "customer onboarding", "product management"];
