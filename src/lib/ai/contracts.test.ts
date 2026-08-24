import { describe, expect, it } from "vitest";

import { sanitizeCareerStrategy, sanitizeInterviewAnswerFeedback, sanitizeInterviewPrep, sanitizeJobDescriptionFeedback, sanitizeResumeAssistantProposal } from "@/lib/ai/contracts";
import { sampleResume } from "@/lib/resume";

describe("career AI response contracts", () => {
  it("keeps bounded, structured career positioning guidance", () => {
    expect(sanitizeCareerStrategy({
      positioningSummary: "Position your product discovery and experiment work as evidence for a growth-focused product role.",
      emphasize: ["Lead with the activation experiment that improved a verified product metric."],
      deemphasize: ["Do not overstate unrelated tooling as core expertise."],
      gapLanguage: ["Frame the pivot through demonstrated customer research and cross-functional delivery."],
    })).toMatchObject({ emphasize: [expect.stringContaining("activation")], gapLanguage: [expect.stringContaining("pivot")] });
  });

  it("rejects interview prep that lacks enough safe questions", () => {
    expect(() => sanitizeInterviewPrep({ practiceNote: "Use specific situations and outcomes you can explain in your own words during the conversation.", questions: [] })).toThrow("enough usable interview questions");
  });

  it("accepts well-formed interview practice", () => {
    const question = { type: "behavioral", question: "Tell me about a time you used customer research to prioritize a difficult product decision.", reason: "The target role asks for customer insight and cross-functional product judgement.", evidenceToUse: "Use your confirmed discovery sessions and the resulting roadmap decision." };
    const prep = sanitizeInterviewPrep({ practiceNote: "Practice concise STAR stories with only outcomes and context you can personally verify.", questions: [question, { ...question, type: "technical" }, question] });
    expect(prep.questions).toHaveLength(3);
  });

  it("keeps evidence-oriented answer feedback without a hiring prediction", () => {
    const feedback = sanitizeInterviewAnswerFeedback({
      verdict: "needs_detail",
      strengths: ["The answer names a real product decision and stays connected to the role's customer focus."],
      improvements: ["Add the business context, your exact action, and the verified result instead of describing the outcome generally."],
      suggestedStructure: ["Situation: name the customer problem.", "Action: explain your personal contribution.", "Result: state only the outcome you can verify."],
    });
    expect(feedback.verdict).toBe("needs_detail");
    expect(feedback.suggestedStructure).toHaveLength(3);
  });

  it("rejects answer feedback with an unknown verdict", () => {
    expect(() => sanitizeInterviewAnswerFeedback({ verdict: "hired", strengths: ["This answer is specific enough to show relevant experience."], improvements: [] }))
      .toThrow("invalid answer-feedback verdict");
  });

  it("keeps structured recruiter job-description feedback", () => {
    const feedback = sanitizeJobDescriptionFeedback({
      summary: "The role is clear about product outcomes and could be more specific about which requirements are essential on day one.",
      strengths: ["The role explains the intended customer and business outcomes."],
      improvements: ["Separate must-have experience from skills that can be developed after joining."],
      requirementsToClarify: ["Clarify the expected seniority and scope of stakeholder ownership."],
    });
    expect(feedback.improvements).toHaveLength(1);
  });

  it("keeps a complete builder proposal while excluding identity and regenerating unsafe ids", () => {
    const proposal = sanitizeResumeAssistantProposal({
      message: "I made the product evidence more specific and kept all unsupported claims out.",
      changes: ["Rewrote one experience bullet using the ABC evidence pattern."],
      draft: {
        templateId: "clarity",
        title: "Growth Product Manager",
        summary: sampleResume.summary,
        skills: sampleResume.skills,
        experience: sampleResume.experience.map((experience) => ({ ...experience, bullets: experience.bullets.map((bullet) => ({ id: bullet.id, text: bullet.text })) })),
        projects: sampleResume.projects.map((project) => ({ ...project, bullets: project.bullets.map((bullet) => ({ id: bullet.id, text: bullet.text })) })),
        education: sampleResume.education,
        certifications: [],
        sectionOrder: sampleResume.sectionOrder,
        locale: "en-IN",
      },
    }, sampleResume);
    expect(proposal.draft.title).toBe("Growth Product Manager");
    expect(proposal.draft.experience[0]?.bullets[0]?.id).toBe("a1");
    expect("email" in proposal.draft).toBe(false);
  });
});
