import { runCachedAiGeneration } from "@/lib/ai/gateway";
import { generateCareerStrategyWithGemini, generateInterviewAnswerFeedbackWithGemini, generateInterviewPrepWithGemini, generateJobFeedbackWithGemini } from "@/lib/ai/gemini";
import type { ResumeDocument } from "@/lib/resume";

export const careerStrategyPromptVersion = "career-strategy-v1";
export const interviewPrepPromptVersion = "interview-prep-v1";
export const interviewAnswerFeedbackPromptVersion = "interview-answer-feedback-v1";
export const jobFeedbackPromptVersion = "job-feedback-v1";

export function generateCareerStrategy(input: { userId: string; resume: ResumeDocument; jobDescription: string }) {
  return runCachedAiGeneration<unknown>({
    ...input,
    task: "career_strategy",
    promptVersion: careerStrategyPromptVersion,
    generate: () => generateCareerStrategyWithGemini(input.resume, input.jobDescription),
  });
}

export function generateInterviewPrep(input: { userId: string; resume: ResumeDocument; jobDescription: string }) {
  return runCachedAiGeneration<unknown>({
    ...input,
    task: "interview_prep",
    promptVersion: interviewPrepPromptVersion,
    generate: () => generateInterviewPrepWithGemini(input.resume, input.jobDescription),
  });
}

export function generateInterviewAnswerFeedback(input: { userId: string; resume: ResumeDocument; jobDescription: string; question: string; answer: string }) {
  return runCachedAiGeneration<unknown>({
    ...input,
    context: JSON.stringify({ question: input.question, answer: input.answer }),
    task: "interview_answer_feedback",
    promptVersion: interviewAnswerFeedbackPromptVersion,
    generate: () => generateInterviewAnswerFeedbackWithGemini(input.resume, input.jobDescription, input.question, input.answer),
  });
}

export function generateJobFeedback(input: { userId: string; jobDescription: string }) {
  return runCachedAiGeneration<unknown>({
    ...input,
    resume: null,
    task: "job_feedback",
    promptVersion: jobFeedbackPromptVersion,
    generate: () => generateJobFeedbackWithGemini(input.jobDescription),
  });
}
