export type ResumeTarget = { title: string; company: string; description: string };

export const emptyResumeTarget: ResumeTarget = { title: "", company: "", description: "" };

export function parseResumeTarget(input: unknown): ResumeTarget {
  if (!input || typeof input !== "object") throw new Error("Choose a valid target job.");
  const { title, company, description } = input as Partial<ResumeTarget>;
  if (typeof title !== "string" || title.length > 140 || typeof company !== "string" || company.length > 140 || typeof description !== "string" || description.length > 20_000) {
    throw new Error("Use up to 140 characters for the job title and company, and up to 20,000 for the description.");
  }
  return { title, company, description };
}
