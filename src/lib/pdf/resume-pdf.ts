import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

import { normalizeResumeDocument, type ResumeDocument } from "@/lib/resume";
import { resolveResumeTemplate } from "@/lib/resume-templates";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const LEFT = 48;
const RIGHT = PAGE_WIDTH - 48;
const BODY_SIZE = 9.2;
const LEADING = 13;

function printable(value: string) {
  return value
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "*")
    .replace(/[^\x20-\x7E\n]/g, "");
}

function wrapText(text: string, font: PDFFont, size: number, width: number) {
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
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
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
    page.drawText(label.toUpperCase(), { x: LEFT, y, font: bold, size: 8.2, color: orange });
    y -= 13;
  };
  const drawLines = (lines: string[], font = regular, size = BODY_SIZE, color = charcoal, indent = 0) => {
    for (const line of lines) {
      ensure(LEADING);
      if (line) page.drawText(line, { x: LEFT + indent, y, font, size, color });
      y -= LEADING;
    }
  };

  page.drawText(printable(resume.name).toUpperCase(), { x: LEFT, y, font: bold, size: 20, color: charcoal });
  y -= 20;
  page.drawText(printable(resume.title), { x: LEFT, y, font: regular, size: 10, color: orange });
  const contact = [resume.email, resume.phone, resume.location, resume.linkedin, resume.github, resume.website].filter(Boolean).map(printable).join(" | ");
  const contactLines = wrapText(contact, regular, 8.4, RIGHT - LEFT);
  y -= 15;
  drawLines(contactLines, regular, 8.4, muted);
  y -= 1;
  drawRule();

  const drawBullet = (text: string) => {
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
      page.drawText(printable(experience.role), { x: LEFT, y, font: bold, size: 10.2, color: charcoal });
      const dates = printable(experience.dates);
      page.drawText(dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, font: regular, size: 8.4, color: muted });
      y -= 13;
      page.drawText(printable(experience.company) + " | " + printable(experience.location), { x: LEFT, y, font: regular, size: 8.8, color: muted });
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
        page.drawText(printable(project.name), { x: LEFT, y, font: bold, size: 10.2, color: charcoal });
        const dates = printable(project.dates);
        page.drawText(dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, font: regular, size: 8.4, color: muted });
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
        page.drawText(printable(education.degree), { x: LEFT, y, font: bold, size: 9.4, color: charcoal });
        const dates = printable(education.dates);
        page.drawText(dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, font: regular, size: 8.4, color: muted });
        y -= 13;
        page.drawText(printable(education.school), { x: LEFT, y, font: regular, size: 8.8, color: muted });
        y -= 17;
      }
    }
    if (section === "certifications" && resume.certifications.length) {
      drawSection("Certifications");
      for (const certification of resume.certifications) {
        ensure(30);
        page.drawText(printable(certification.name), { x: LEFT, y, font: bold, size: 9.4, color: charcoal });
        const dates = printable(certification.date);
        if (dates) page.drawText(dates, { x: RIGHT - regular.widthOfTextAtSize(dates, 8.4), y: y + 1, font: regular, size: 8.4, color: muted });
        y -= 13;
        const details = [certification.issuer, certification.credentialId, certification.url].filter(Boolean).map(printable).join(" | ");
        if (details) { page.drawText(details, { x: LEFT, y, font: regular, size: 8.8, color: muted }); y -= 17; }
      }
    }
  }

  const pages = pdf.getPages();
  pages.forEach((documentPage, index) => {
    const label = "GetResume AI | " + String(index + 1) + " / " + String(pages.length);
    documentPage.drawText(label, { x: LEFT, y: 26, font: regular, size: 7.2, color: muted });
  });
  return pdf.save();
}
