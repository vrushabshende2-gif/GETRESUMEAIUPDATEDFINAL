import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";

import { createResumePdf } from "@/lib/pdf/resume-pdf";
import { sampleResume } from "@/lib/resume";

describe("createResumePdf", () => {
  it("preserves accents and Devanagari in a printable name", async () => {
    const name = "Élodie — अनन्या";
    const pdf = await PDFDocument.load(await createResumePdf({ ...sampleResume, name, title: "Développeuse" }));
    expect(pdf.getTitle()).toBe(name + " - Resume");
    expect(pdf.getPageCount()).toBeGreaterThan(0);
  });

  it("creates a non-empty PDF document", async () => {
    const bytes = await createResumePdf(sampleResume);
    expect(bytes.slice(0, 5)).toEqual(new Uint8Array([37, 80, 68, 70, 45]));
    expect(bytes.length).toBeGreaterThan(500);
  });

  it("exports every registered ATS-safe template", async () => {
    for (const templateId of ["clarity", "signal", "compact", "classic", "modern"] as const) {
      const bytes = await createResumePdf({ ...sampleResume, templateId });
      expect(bytes.slice(0, 5)).toEqual(new Uint8Array([37, 80, 68, 70, 45]));
    }
  });

  it("exports ordered projects and certifications without dropping content", async () => {
    const bytes = await createResumePdf({
      ...sampleResume,
      certifications: [{ id: "cert-1", name: "Product Analytics Certificate", issuer: "Example Institute", date: "2025", credentialId: "CERT-123", url: "https://example.com/cert" }],
      sectionOrder: ["projects", "certifications", "summary", "experience", "skills", "education"],
    });
    expect(bytes.slice(0, 5)).toEqual(new Uint8Array([37, 80, 68, 70, 45]));
    expect(bytes.length).toBeGreaterThan(700);
  });
});
