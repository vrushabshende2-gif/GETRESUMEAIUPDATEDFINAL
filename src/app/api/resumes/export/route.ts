import { isResumeDocument } from "@/lib/ai/contracts";
import { currentSession } from "@/lib/auth/service";
import { getSavedResumeForExport, saveResume } from "@/lib/db/resumes";
import { createResumePdf } from "@/lib/pdf/resume-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeFilename(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "resume";
}

export async function POST(request: Request) {
  const user = await currentSession();
  if (!user) return Response.json({ error: "Sign in to export a resume." }, { status: 401 });
  try {
    const input = await request.json() as { resume?: unknown; expectedUpdatedAt?: unknown };
    if (!isResumeDocument(input.resume)) return Response.json({ error: "The resume format is not valid." }, { status: 400 });
    if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== "string") return Response.json({ error: "Choose a valid saved version." }, { status: 400 });
    const saved = input.expectedUpdatedAt !== undefined
      ? await getSavedResumeForExport(user, input.resume.id, input.expectedUpdatedAt)
      : (await saveResume(user, input.resume.id, input.resume, "Exported PDF")).resume;
    const pdf = await createResumePdf(saved);
    return new Response(pdf.buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": "attachment; filename=\"" + safeFilename(user.fullName) + "-resume.pdf\"",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "We could not export your resume." }, { status: 400 });
  }
}
