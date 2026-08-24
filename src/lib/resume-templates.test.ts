import { describe, expect, it } from "vitest";

import { analyzeResume } from "@/lib/ats";
import { sampleJobDescription, sampleResume } from "@/lib/resume";
import { recommendResumeTemplate } from "@/lib/resume-templates";

describe("resume template recommendations", () => {
  it("prioritizes a conservative reading order when parser confidence is weak", () => {
    const sparseResume = { ...sampleResume, phone: "", location: "", education: [], skills: [] };
    const recommendation = recommendResumeTemplate(sparseResume, sampleJobDescription, analyzeResume(sparseResume, sampleJobDescription));
    expect(recommendation).toMatchObject({ templateId: "clarity" });
  });

  it("recommends a conventional leadership hierarchy for experienced leadership roles", () => {
    const jobDescription = "Director of Product\nRequired: leadership, product strategy, stakeholder management\nPreferred: B2B SaaS";
    const recommendation = recommendResumeTemplate(sampleResume, jobDescription, analyzeResume(sampleResume, jobDescription));
    expect(recommendation).toMatchObject({ templateId: "classic" });
  });
});
