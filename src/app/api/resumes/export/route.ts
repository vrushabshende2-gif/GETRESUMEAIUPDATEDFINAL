import { isResumeDocument } from "@/lib/ai/contracts";
import { currentSession } from "@/lib/auth/service";
import { saveResume } from "@/lib/db/resumes";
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
    const input = await request.json() as { resume?: unknown };
    if (!isResumeDocument(input.resume)) return Response.json({ error: "The resume format is not valid." }, { status: 400 });
    const saved = await saveResume(user, input.resume.id, input.resume, "Exported PDF");
    const pdf = await createResumePdf(saved.resume);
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
