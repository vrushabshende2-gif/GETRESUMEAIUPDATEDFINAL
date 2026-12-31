import "regenerator-runtime/runtime";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type PDFPageDrawTextOptions } from "pdf-lib";

import { normalizeResumeDocument, type ResumeDocument } from "@/lib/resume";
import { resolveResumeTemplate } from "@/lib/resume-templates";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const LEFT = 48;
const RIGHT = PAGE_WIDTH - 48;
const BODY_SIZE = 9.2;
const LEADING = 13;

const fontsDirectory = join(process.cwd(), "src", "assets", "resume-fonts");
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function printable(value: string) {
  return value.normalize("NFC").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").replace(/\t/g, " ");
}

type ResumePdfFont = {
  widthOfTextAtSize(text: string, size: number): number;
  draw(page: PDFPage, text: string, options: PDFPageDrawTextOptions & { x: number; size: number }): void;
};

async function resumeFont(pdf: PDFDocument, weight: "Regular" | "Bold"): Promise<ResumePdfFont> {
  const fonts = await Promise.all(["NotoSans", "NotoSansDevanagari"].map(async (family) => {
    const font = await pdf.embedFont(await readFile(join(fontsDirectory, family + "-" + weight + ".ttf")), { subset: true });
    return { font, glyphs: new Set(font.getCharacterSet()) };
  }));
  function runs(text: string) {
    const result: { font: PDFFont; text: string }[] = [];
    for (const { segment } of graphemes.segment(text)) {
      const match = fonts.find(({ glyphs }) => [...segment].every((char) => glyphs.has(char.codePointAt(0)!) || char === "\u200C" || char === "\u200D"));
      if (!match) throw new Error("The PDF font does not support this character: " + segment + ". Your saved resume was preserved.");
      const last = result.at(-1);
      if (last?.font === match.font) last.text += segment;
      else result.push({ font: match.font, text: segment });
    }
    return result;
  }
  return {
    widthOfTextAtSize: (text, size) => runs(text).reduce((width, part) => width + part.font.widthOfTextAtSize(part.text, size), 0),
    draw(page, text, options) {
      let x = options.x;
      for (const part of runs(text)) {
        page.drawText(part.text, { ...options, x, font: part.font });
        x += part.font.widthOfTextAtSize(part.text, options.size);
      }
    },
  };
}

function wrapText(text: string, font: ResumePdfFont, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of printable(text).split("\n")) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(""); continue; }
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= width || !line) line = candidate;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export async function createResumePdf(resume: ResumeDocument) {
  resume = normalizeResumeDocument(resume);
  const pdf = await PDFDocument.create();
  pdf.setTitle(printable(resume.name) + " - Resume");
  pdf.setAuthor("GetResume AI");
  pdf.setSubject("ATS-friendly resume");
  pdf.setCreator("GetResume AI");
  pdf.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all([resumeFont(pdf, "Regular"), resumeFont(pdf, "Bold")]);
  const template = resolveResumeTemplate(resume.templateId);
  const orange = template.accent === "plum" ? rgb(0.29, 0.16, 0.31) : template.accent === "aqua" ? rgb(0.1, 0.47, 0.43) : rgb(0.78, 0.25, 0.08);
  const charcoal = rgb(0.13, 0.1, 0.08);
  const muted = rgb(0.38, 0.35, 0.32);
  const bodySize = template.id === "compact" ? 8.8 : BODY_SIZE;
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - 52;

  const newPage = () => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - 50;
  };
  const ensure = (height: number) => { if (y - height < 48) newPage(); };
  const drawRule = () => { page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 1.1, color: orange }); y -= 14; };
  const drawSection = (label: string) => {
    ensure(28);
    bold.draw(page, label.toUpperCase(), { x: LEFT, y, size: 8.2, color: orange });
    y -= 13;
  };
  const drawLines = (lines: string[], font = regular, size = BODY_SIZE, color = charcoal, indent = 0) => {
    for (const line of lines) {
      ensure(LEADING);
      if (line) font.draw(page, line, { x: LEFT + indent, y, size, color });
      y -= LEADING;
    }
  };

  bold.draw(page, printable(resume.name), { x: LEFT, y, size: 20, color: charcoal });
  y -= 20;
  regular.draw(page, printable(resume.title), { x: LEFT, y, size: 10, color: orange });
  const contact = [resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.website].filter(Boolean).map(printable).join(" | ");
  const contactLines = wrapText(contact, regular, 8.4, RIGHT - LEFT);
  y -= 15;
  drawLines(contactLines, regular, 8.4, muted);
  y -= 1;
  drawRule();

  const drawBullet = (text: string) => {
    if (!text.trim()) return;
    const lines = wrapText(text, regular, bodySize, RIGHT - LEFT - 13);
    ensure(lines.length * LEADING + 3);
    page.drawCircle({ x: LEFT + 3, y: y + 3.2, size: 1.5, color: orange });
    drawLines(lines, regular, bodySize, charcoal, 11);
    y -= 2;
  };
  const drawExperience = () => {
    drawSection("Experience");
    for (const experience of resume.experience) {
      ensure(48);
      bold.draw(page, printable(experience.role), { x: LEFT, y, size: 10.2, color: charcoal });
      const dates = printable(experience.dates);
      regular.draw(page, dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, size: 8.4, color: muted });
      y -= 13;
      regular.draw(page, printable(experience.company) + " | " + printable(experience.location), { x: LEFT, y, size: 8.8, color: muted });
      y -= 13;
      for (const bullet of experience.bullets) drawBullet(bullet.text);
      y -= 5;
    }
  };

  for (const section of resume.sectionOrder) {
    if (section === "summary" && resume.summary.trim()) {
      drawSection("Profile");
      drawLines(wrapText(resume.summary, regular, bodySize, RIGHT - LEFT), regular, bodySize);
      y -= 6;
    }
    if (section === "experience" && resume.experience.length) drawExperience();
    if (section === "projects" && resume.projects.length) {
      drawSection("Projects");
      for (const project of resume.projects) {
        ensure(42);
        bold.draw(page, printable(project.name), { x: LEFT, y, size: 10.2, color: charcoal });
        const dates = printable(project.dates);
        regular.draw(page, dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, size: 8.4, color: muted });
        y -= 13;
        const projectLine = [project.description, project.link].filter(Boolean).map(printable).join(" | ");
        if (projectLine) { drawLines(wrapText(projectLine, regular, 8.8, RIGHT - LEFT), regular, 8.8, muted); }
        for (const bullet of project.bullets) drawBullet(bullet.text);
        y -= 5;
      }
    }
    if (section === "skills" && resume.skills.length) {
      drawSection("Skills");
      drawLines(wrapText(resume.skills.map(printable).join(" | "), regular, bodySize, RIGHT - LEFT), regular, bodySize);
      y -= 6;
    }
    if (section === "education" && resume.education.length) {
      drawSection("Education");
      for (const education of resume.education) {
        ensure(30);
        bold.draw(page, printable(education.degree), { x: LEFT, y, size: 9.4, color: charcoal });
        const dates = printable(education.dates);
        regular.draw(page, dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, size: 8.4, color: muted });
        y -= 13;
        regular.draw(page, printable(education.school), { x: LEFT, y, size: 8.8, color: muted });
        y -= 17;
      }
    }
    if (section === "certifications" && resume.certifications.length) {
      drawSection("Certifications");
      for (const certification of resume.certifications) {
        ensure(30);
        bold.draw(page, printable(certification.name), { x: LEFT, y, size: 9.4, color: charcoal });
        const dates = printable(certification.date);
        if (dates) regular.draw(page, dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, size: 8.4, color: muted });
        y -= 13;
        const details = [certification.issuer, certification.credentialId, certification.url].filter(Boolean).map(printable).join(" | ");
        if (details) { regular.draw(page, details, { x: LEFT, y, size: 8.8, color: muted }); y -= 17; }
      }
    }
  }

  const pages = pdf.getPages();
  pages.forEach((documentPage, index) => {
    const label = "GetResume AI | " + String(index + 1) + " / " + String(pages.length);
    regular.draw(documentPage, label, { x: LEFT, y: 26, size: 7.2, color: muted });
  });
  return pdf.save();
}
