import { neon } from "@neondatabase/serverless";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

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
const schemaPath = resolve("infra/postgres/schema.sql");

if (!databaseUrl) {
  console.error("DATABASE_URL is required. Add your Neon pooled connection string to the environment before running this migration.");
  process.exit(1);
}
if (!existsSync(schemaPath)) {
  console.error("Postgres schema file not found: " + schemaPath);
  process.exit(1);
}

const statements = readFileSync(schemaPath, "utf8")
  .replace(/^\s*--.*$/gm, "")
  .split(";")
  .map((statement) => statement.trim())
  .filter(Boolean);

const sql = neon(databaseUrl);
await sql.transaction(statements.map((statement) => sql.query(statement)));

console.log("Applied " + statements.length + " idempotent schema statements to Postgres.");
