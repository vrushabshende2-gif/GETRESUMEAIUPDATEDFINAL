import { describe, expect, it } from "vitest";

import { analyzeResume } from "@/lib/ats";
import { roleRequirements, sampleJobDescription, sampleResume } from "@/lib/resume";

describe("ATS diagnostics", () => {
  it("returns explainable category scores and findings for a valid resume", () => {
    const report = analyzeResume(sampleResume, sampleJobDescription);
    expect(report.overall).toBeGreaterThan(0);
    expect(report.overall).toBeLessThanOrEqual(100);
    expect(report.categories).toHaveLength(5);
    expect(report.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "coverage" }),
      expect.objectContaining({ category: "impact" }),
      expect.objectContaining({ category: "structure" }),
    ]));
    expect(report.atsCompatibility).toBeGreaterThan(0);
    expect(report.jobMatch).toBeGreaterThan(0);
    expect(report.evidenceQuality).toBeGreaterThan(0);
    expect(report.scoreVersion).toBe("ats-evidence-v4");
    expect(report.categories.find((category) => category.key === "structure")?.value).toBe(100);
    expect(report.parser.profile).toBe("standard-ats-v1");
    expect(report.parsers).toHaveLength(3);
    expect(report.parsers.map((parser) => parser.profile)).toEqual(["standard-ats-v1", "table-sensitive-v1", "header-sensitive-v1"]);
    expect(report.requirements.every((requirement) => requirement.status === "matched" || requirement.status === "missing")).toBe(true);
  });

  it("recognizes confirmed job language without hiding unsupported requirements", () => {
    const alignedResume = { ...sampleResume, skills: [...sampleResume.skills, ...roleRequirements] };
    const report = analyzeResume(alignedResume, sampleJobDescription);
    expect(report.missing).toHaveLength(0);
    expect(report.matched).toHaveLength(report.requirements.length);
    expect(report.categories.find((category) => category.key === "coverage")?.value).toBeGreaterThanOrEqual(80);
  });

  it("flags incomplete contact data as a structural risk", () => {
    const report = analyzeResume({ ...sampleResume, phone: "" }, sampleJobDescription);
    expect(report.categories.find((category) => category.key === "structure")?.value).toBeLessThan(100);
    expect(report.findings.find((finding) => finding.category === "structure")?.severity).toBe("critical");
    expect(report.parser.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ code: "contact-incomplete", severity: "critical" })]));
  });

  it("changes weighting transparently for technical job descriptions", () => {
    const report = analyzeResume(sampleResume, "Senior data engineer responsible for SQL, cloud software systems, and technical platform security.");
    expect(report.scoringProfile).toMatchObject({ id: "technical", label: "Technical role weighting" });
    expect(report.scoringProfile.weights.coverage).toBeGreaterThan(report.scoringProfile.weights.writing);
  });

  it("weights explicit must-have requirements above preferred evidence and distinguishes equivalent matches", () => {
    const report = analyzeResume(sampleResume, [
      "Product Manager",
      "Required: SQL and stakeholder management.",
      "Preferred: Tableau dashboard experience.",
    ].join("\n"));
    const sql = report.requirements.find((item) => item.requirement === "SQL");
    const tableau = report.requirements.find((item) => item.requirement === "Data visualization");
    expect(sql).toMatchObject({ priority: "must", status: "matched" });
    expect(tableau).toMatchObject({ priority: "preferred", status: "missing", matchType: "missing" });
  });
});
