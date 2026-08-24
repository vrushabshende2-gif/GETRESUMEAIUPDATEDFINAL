import { describe, expect, it } from "vitest";

import { semanticMatch } from "@/lib/matching";
import { sampleResume } from "@/lib/resume";

describe("explainable semantic matching", () => {
  it("recognizes equivalent leadership phrasing without literal keyword dependence", () => {
    const resume = {
      ...sampleResume,
      summary: "Product leader who managed cross-departmental delivery with design, engineering, and commercial partners.",
      skills: sampleResume.skills.filter((skill) => skill.toLowerCase() !== "stakeholder management"),
    };
    const match = semanticMatch(resume, "Lead a cross-functional squad and align stakeholders around customer outcomes.");
    expect(match.matchedConcepts).toContain("cross-functional leadership");
    expect(match.score).toBeGreaterThan(0);
  });
});
