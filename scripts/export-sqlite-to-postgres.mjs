import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { join } from "node:path";

const databasePath = process.env.DATABASE_PATH || join(process.cwd(), "data", "getresume.db");
const tableOrder = [
  "users", "profile_contacts", "otp_challenges", "sessions", "organizations", "verified_organizations", "organization_memberships",
  "resumes", "resume_targets", "career_profiles", "career_profile_snapshots", "platform_settings", "resume_revisions", "jobs", "job_applications",
  "assessments", "assessment_attempts", "review_shares", "review_comments", "audit_logs", "ai_generations", "ats_score_history",
  "background_tasks", "rate_limit_counters",
];

function literal(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  if (typeof value === "bigint") return String(value);
  if (Buffer.isBuffer(value)) return "decode('" + value.toString("hex") + "', 'hex')";
  return "'" + String(value).replaceAll("'", "''").replaceAll("\u0000", "") + "'";
}

if (!existsSync(databasePath)) {
  console.error("SQLite database not found: " + databasePath);
  process.exit(1);
}

const sqlite = new Database(databasePath, { readonly: true });
console.log("BEGIN;");
for (const table of tableOrder) {
  const exists = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (!exists) continue;
  const columns = sqlite.prepare("PRAGMA table_info(" + table + ")").all().map((column) => column.name);
  const rows = sqlite.prepare("SELECT * FROM " + table).all();
  for (const row of rows) {
    console.log("INSERT INTO " + table + " (" + columns.join(", ") + ") VALUES (" + columns.map((column) => literal(row[column])).join(", ") + ") ON CONFLICT DO NOTHING;");
  }
}
console.log("COMMIT;");
sqlite.close();
