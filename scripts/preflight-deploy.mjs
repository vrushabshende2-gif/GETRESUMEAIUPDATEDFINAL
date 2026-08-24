import { existsSync, readFileSync } from "node:fs";

function envFromFile() {
  const path = ".env";
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || line.trimStart().startsWith("#")) continue;
    values[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
  return values;
}

const values = { ...envFromFile(), ...process.env };
const errors = [];
const warnings = [];

for (const key of ["GEMINI_API_KEY", "RESEND_API_KEY", "EMAIL_FROM", "TASK_RUNNER_SECRET"]) {
  if (!values[key]?.trim()) errors.push(key + " is required for a production deployment.");
}
if (values.EMAIL_FROM?.includes("onboarding@resend.dev")) warnings.push("EMAIL_FROM uses Resend’s development sender; verify your own domain before real-user launch.");
if (values.DATABASE_DRIVER === "sqlite") warnings.push("SQLite mode is only suitable for one long-lived instance with a persistent volume; do not use it on Vercel or Render free tier.");
else if (!values.DATABASE_URL?.trim()) errors.push("DATABASE_URL is required for a serverless deployment. Use a free Neon pooled Postgres connection string.");

for (const warning of warnings) console.warn("WARN: " + warning);
for (const error of errors) console.error("ERROR: " + error);
if (errors.length) process.exit(1);
console.log("Deployment preflight passed without revealing secret values.");
