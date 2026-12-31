import Database from "better-sqlite3";
import { neon } from "@neondatabase/serverless";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function loadLocalEnvironment() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || line.trimStart().startsWith("#") || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
}

loadLocalEnvironment();

const databaseUrl = process.env.DATABASE_URL?.trim();
const databasePath = process.env.DATABASE_PATH || join(process.cwd(), "data", "getresume.db");
const tableOrder = [
  "users", "profile_contacts", "otp_challenges", "sessions", "organizations", "verified_organizations", "organization_memberships",
  "resumes", "resume_targets", "career_profiles", "career_profile_snapshots", "platform_settings", "resume_revisions", "jobs", "job_applications",
  "assessments", "assessment_attempts", "review_shares", "review_comments", "audit_logs", "ai_generations", "ats_score_history",
  "background_tasks", "rate_limit_counters",
];

if (!databaseUrl) {
  console.error("DATABASE_URL is required. Add your Neon pooled connection string to the environment before importing data.");
  process.exit(1);
}
if (!existsSync(databasePath)) {
  console.error("SQLite database not found: " + databasePath);
  process.exit(1);
}

const sqlite = new Database(databasePath, { readonly: true });
const sql = neon(databaseUrl);
let importedRows = 0;

try {
  for (const table of tableOrder) {
    const exists = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    if (!exists) continue;
    const columns = sqlite.prepare("PRAGMA table_info(" + table + ")").all().map((column) => column.name);
    const rows = sqlite.prepare("SELECT * FROM " + table).all();
    if (!rows.length) continue;
    const placeholders = columns.map((_, index) => "$" + String(index + 1)).join(", ");
    const statement = "INSERT INTO " + table + " (" + columns.join(", ") + ") VALUES (" + placeholders + ") ON CONFLICT DO NOTHING";
    for (const row of rows) {
      await sql.query(statement, columns.map((column) => row[column] ?? null));
      importedRows += 1;
    }
  }
} finally {
  sqlite.close();
}

console.log("Imported " + importedRows + " SQLite rows into Postgres. Existing matching rows were left unchanged.");
