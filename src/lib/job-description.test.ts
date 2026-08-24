import { describe, expect, it } from "vitest";

import {
  hasMinimumJobDescription,
  isValidJobDescription,
  jobDescriptionLineCount,
  maximumJobDescriptionCharacters,
  minimumJobDescriptionLines,
} from "@/lib/job-description";

const lines = Array.from({ length: minimumJobDescriptionLines }, (_, index) => `Requirement ${index + 1}: demonstrate relevant outcomes.`).join("\n");

describe("target job description validation", () => {
  it("counts meaningful, rather than blank or bullet-only, lines", () => {
    const value = `\n• ${lines.replace(/\n/g, "\n- ")}\n-\n`;
    expect(jobDescriptionLineCount(value)).toBe(minimumJobDescriptionLines);
    expect(hasMinimumJobDescription(value)).toBe(true);
  });

  it("requires twenty useful lines and applies the common character cap", () => {
    expect(isValidJobDescription(lines)).toBe(true);
    expect(isValidJobDescription(lines.split("\n").slice(0, -1).join("\n"))).toBe(false);
    expect(isValidJobDescription("a\n".repeat(maximumJobDescriptionCharacters))).toBe(false);
  });
});
