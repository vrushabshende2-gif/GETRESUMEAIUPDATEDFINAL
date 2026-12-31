import Database from "better-sqlite3";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import WebSocket from "ws";

import { assessmentCatalog } from "@/lib/assessments/catalog";

const databasePath = process.env.DATABASE_PATH || join(process.cwd(), "data", "getresume.db");
const configuredDatabaseUrl = process.env.DATABASE_URL?.trim();
const usePostgres = process.env.DATABASE_DRIVER === "postgres" || (
  process.env.DATABASE_DRIVER !== "sqlite"
  && Boolean(configuredDatabaseUrl)
  && process.env.NODE_ENV !== "test"
);

type SqlValue = string | number | boolean | null | undefined;

type SQLiteCompatibleStatement = {
  get(...values: SqlValue[]): unknown;
  all(...values: SqlValue[]): unknown[];
  run(...values: SqlValue[]): { changes: number };
};

export type DatabaseClient = {
  readonly dialect: "sqlite" | "postgres";
  /** @deprecated Test-fixture compatibility only. Application code must use async methods. */
  prepare(query: string): SQLiteCompatibleStatement;
  get<T>(query: string, values?: SqlValue[]): Promise<T | undefined>;
  all<T>(query: string, values?: SqlValue[]): Promise<T[]>;
  run(query: string, values?: SqlValue[]): Promise<{ changes: number }>;
  transaction<T>(work: (transaction: DatabaseClient) => Promise<T>): Promise<T>;
};

type GlobalDatabase = {
  /** Legacy test-fixture handle. New application code uses getResumeDatabaseClient. */
  getResumeDatabase?: Database.Database;
  getResumeSqliteDatabase?: Database.Database;
  getResumePostgresPool?: Pool;
  getResumeDatabaseClient?: DatabaseClient;
};

const globalForDatabase = globalThis as unknown as GlobalDatabase;

// Interactive transactions use Neon over WebSockets. This keeps the adapter
// compatible with Node runtimes that do not expose a built-in WebSocket yet.
neonConfig.webSocketConstructor = WebSocket;

function createDatabase() {
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  database.pragma("busy_timeout = 5000");
  try {
    database.pragma("journal_mode = WAL");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("database is locked")) throw error;
  }
  database.pragma("foreign_keys = ON");
  database.exec([
    "CREATE TABLE IF NOT EXISTS users (",
    " id TEXT PRIMARY KEY,",
    " email TEXT NOT NULL UNIQUE COLLATE NOCASE,",
    " full_name TEXT NOT NULL,",
    " password_hash TEXT NOT NULL,",
    " role TEXT NOT NULL DEFAULT 'candidate' CHECK(role IN ('candidate', 'recruiter', 'admin')),",
    " is_discoverable INTEGER NOT NULL DEFAULT 0,",
    " email_verified_at TEXT,",
    " last_login_at TEXT,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS profile_contacts (",
    " user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,",
    " phone_country_code TEXT NOT NULL DEFAULT '+91',",
    " phone_national_number TEXT NOT NULL DEFAULT '',",
    " address TEXT NOT NULL DEFAULT '',",
    " linkedin TEXT NOT NULL DEFAULT '',",
    " github TEXT NOT NULL DEFAULT '',",
    " website TEXT NOT NULL DEFAULT '',",
    " created_at TEXT NOT NULL,",
    " updated_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS otp_challenges (",
    " id TEXT PRIMARY KEY,",
    " email TEXT NOT NULL COLLATE NOCASE,",
    " purpose TEXT NOT NULL CHECK(purpose IN ('verify_email', 'reset_password')),",
    " code_hash TEXT NOT NULL,",
    " attempts INTEGER NOT NULL DEFAULT 0,",
    " expires_at TEXT NOT NULL,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS sessions (",
    " id TEXT PRIMARY KEY,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " token_hash TEXT NOT NULL UNIQUE,",
    " expires_at TEXT NOT NULL,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS organizations (",
    " id TEXT PRIMARY KEY,",
    " name TEXT NOT NULL,",
    " slug TEXT NOT NULL UNIQUE,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS organization_memberships (",
    " organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " role TEXT NOT NULL CHECK(role IN ('owner', 'recruiter')),",
    " PRIMARY KEY (organization_id, user_id)",
    ");",
    "CREATE TABLE IF NOT EXISTS resumes (",
    " id TEXT PRIMARY KEY,",
    " owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " parent_id TEXT REFERENCES resumes(id) ON DELETE SET NULL,",
    " name TEXT NOT NULL,",
    " target_job_id TEXT,",
    " content_json TEXT NOT NULL,",
    " is_master INTEGER NOT NULL DEFAULT 0,",
    " created_at TEXT NOT NULL,",
    " updated_at TEXT NOT NULL",
    ");",
    "WITH ranked_masters AS (",
    " SELECT id, ROW_NUMBER() OVER (PARTITION BY owner_id ORDER BY created_at ASC, id ASC) AS position",
    " FROM resumes WHERE is_master = 1",
    ") UPDATE resumes SET is_master = 0 WHERE id IN (SELECT id FROM ranked_masters WHERE position > 1);",
    "CREATE UNIQUE INDEX IF NOT EXISTS resumes_one_master_per_owner ON resumes(owner_id) WHERE is_master = 1;",
    "CREATE TABLE IF NOT EXISTS career_profiles (",
    " user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,",
    " content_json TEXT NOT NULL,",
    " created_at TEXT NOT NULL,",
    " updated_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS career_profile_snapshots (",
    " id TEXT PRIMARY KEY,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " source TEXT NOT NULL CHECK(source IN ('resume', 'preferences')),",
    " snapshot_json TEXT NOT NULL,",
    " created_at TEXT NOT NULL,",
    " UNIQUE(user_id, snapshot_json)",
    ");",
    "CREATE INDEX IF NOT EXISTS career_profile_snapshots_user_created_idx ON career_profile_snapshots(user_id, created_at DESC);",
    "CREATE TABLE IF NOT EXISTS platform_settings (",
    " setting_key TEXT PRIMARY KEY,",
    " value_json TEXT NOT NULL,",
    " updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,",
    " updated_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS resume_revisions (",
    " id TEXT PRIMARY KEY,",
    " resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,",
    " revision_number INTEGER NOT NULL,",
    " content_json TEXT NOT NULL,",
    " change_summary TEXT NOT NULL,",
    " created_at TEXT NOT NULL,",
    " UNIQUE(resume_id, revision_number)",
    ");",
    "CREATE INDEX IF NOT EXISTS resume_revisions_resume_created_idx ON resume_revisions(resume_id, created_at DESC);",
    "CREATE TABLE IF NOT EXISTS jobs (",
    " id TEXT PRIMARY KEY,",
    " organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,",
    " title TEXT NOT NULL,",
    " company TEXT NOT NULL,",
    " location TEXT NOT NULL,",
    " employment_type TEXT NOT NULL,",
    " description TEXT NOT NULL,",
    " status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft', 'published', 'closed')),",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS job_applications (",
    " id TEXT PRIMARY KEY,",
    " job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE RESTRICT,",
    " resume_revision_id TEXT REFERENCES resume_revisions(id) ON DELETE SET NULL,",
    " status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted', 'reviewing', 'interview', 'offer', 'rejected', 'withdrawn')),",
    " created_at TEXT NOT NULL,",
    " updated_at TEXT NOT NULL,",
    " UNIQUE(job_id, user_id)",
    ");",
    "CREATE INDEX IF NOT EXISTS job_applications_job_status_idx ON job_applications(job_id, status, updated_at DESC);",
    "CREATE TABLE IF NOT EXISTS assessments (",
    " id TEXT PRIMARY KEY,",
    " title TEXT NOT NULL,",
    " competency TEXT NOT NULL,",
    " duration_minutes INTEGER NOT NULL,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS assessment_attempts (",
    " id TEXT PRIMARY KEY,",
    " assessment_id TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " score INTEGER NOT NULL,",
    " verified_at TEXT,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS review_shares (",
    " id TEXT PRIMARY KEY,",
    " resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,",
    " revision_id TEXT REFERENCES resume_revisions(id) ON DELETE SET NULL,",
    " token_hash TEXT NOT NULL UNIQUE,",
    " expires_at TEXT,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE TABLE IF NOT EXISTS audit_logs (",
    " id TEXT PRIMARY KEY,",
    " user_id TEXT REFERENCES users(id) ON DELETE SET NULL,",
    " organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,",
    " action TEXT NOT NULL,",
    " resource_type TEXT NOT NULL,",
    " resource_id TEXT NOT NULL,",
    " metadata_json TEXT NOT NULL DEFAULT '{}',",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE INDEX IF NOT EXISTS audit_logs_resource_idx ON audit_logs(resource_type, resource_id, created_at DESC);",
    "CREATE TABLE IF NOT EXISTS ai_generations (",
    " id TEXT PRIMARY KEY,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " resume_id TEXT REFERENCES resumes(id) ON DELETE SET NULL,",
    " task TEXT NOT NULL,",
    " prompt_version TEXT NOT NULL,",
    " input_hash TEXT NOT NULL,",
    " model TEXT NOT NULL,",
    " status TEXT NOT NULL CHECK(status IN ('pending', 'complete', 'failed', 'cached')),",
    " cached_from_id TEXT REFERENCES ai_generations(id) ON DELETE SET NULL,",
    " output_json TEXT,",
    " input_tokens_estimate INTEGER NOT NULL DEFAULT 0,",
    " output_tokens_estimate INTEGER NOT NULL DEFAULT 0,",
    " created_at TEXT NOT NULL,",
    " completed_at TEXT",
    ");",
    "CREATE INDEX IF NOT EXISTS ai_generations_cache_idx ON ai_generations(user_id, task, prompt_version, input_hash, status, created_at DESC);",
    "CREATE TABLE IF NOT EXISTS ats_score_history (",
    " id TEXT PRIMARY KEY,",
    " user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,",
    " resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,",
    " input_hash TEXT NOT NULL,",
    " job_label TEXT NOT NULL,",
    " overall_score INTEGER NOT NULL,",
    " report_json TEXT NOT NULL,",
    " created_at TEXT NOT NULL,",
    " UNIQUE(resume_id, input_hash)",
    ");",
    "CREATE INDEX IF NOT EXISTS ats_score_history_resume_created_idx ON ats_score_history(resume_id, created_at DESC);",
    "CREATE TABLE IF NOT EXISTS background_tasks (",
    " id TEXT PRIMARY KEY,",
    " kind TEXT NOT NULL,",
    " payload_json TEXT NOT NULL,",
    " dedupe_key TEXT UNIQUE,",
    " status TEXT NOT NULL CHECK(status IN ('pending', 'running', 'complete', 'failed')),",
    " attempts INTEGER NOT NULL DEFAULT 0,",
    " run_after TEXT NOT NULL,",
    " locked_at TEXT,",
    " completed_at TEXT,",
    " error_message TEXT,",
    " created_at TEXT NOT NULL",
    ");",
    "CREATE INDEX IF NOT EXISTS background_tasks_ready_idx ON background_tasks(status, run_after);",
    "CREATE TABLE IF NOT EXISTS rate_limit_counters (",
    " key_hash TEXT PRIMARY KEY,",
    " hits INTEGER NOT NULL,",
    " reset_at TEXT NOT NULL,",
    " updated_at TEXT NOT NULL",
    ");",
    "CREATE INDEX IF NOT EXISTS rate_limit_counters_reset_idx ON rate_limit_counters(reset_at);",
    "CREATE TABLE IF NOT EXISTS review_comments (",
    " id TEXT PRIMARY KEY,",
    " review_share_id TEXT NOT NULL REFERENCES review_shares(id) ON DELETE CASCADE,",
    " author_name TEXT NOT NULL,",
    " body TEXT NOT NULL,",
    " created_at TEXT NOT NULL",
    ");",
  ].join("\n"));
  const userColumns = database.prepare("PRAGMA table_info(users)").all() as { name: string }[];
  if (!userColumns.some((column) => column.name === "is_discoverable")) database.exec("ALTER TABLE users ADD COLUMN is_discoverable INTEGER NOT NULL DEFAULT 0");
  if (!userColumns.some((column) => column.name === "last_login_at")) database.exec("ALTER TABLE users ADD COLUMN last_login_at TEXT");
  const reviewShareColumns = database.prepare("PRAGMA table_info(review_shares)").all() as { name: string }[];
  if (!reviewShareColumns.some((column) => column.name === "revision_id")) database.exec("ALTER TABLE review_shares ADD COLUMN revision_id TEXT REFERENCES resume_revisions(id) ON DELETE SET NULL");
  if (!reviewShareColumns.some((column) => column.name === "show_contact")) database.exec("ALTER TABLE review_shares ADD COLUMN show_contact INTEGER NOT NULL DEFAULT 0");
  database.exec("CREATE TABLE IF NOT EXISTS resume_targets (resume_id TEXT PRIMARY KEY REFERENCES resumes(id) ON DELETE CASCADE, title TEXT NOT NULL, company TEXT NOT NULL, description TEXT NOT NULL)");
  database.exec("CREATE TABLE IF NOT EXISTS verified_organizations (organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE, verified_at TEXT NOT NULL, verified_by TEXT REFERENCES users(id) ON DELETE SET NULL)");
  database.transaction(() => {
    const inserted = database.prepare("INSERT OR IGNORE INTO platform_settings (setting_key, value_json, updated_at) VALUES ('migration.discovery_opt_in', 'true', ?)").run(new Date().toISOString());
    if (inserted.changes) database.exec("UPDATE users SET is_discoverable = 0 WHERE role = 'candidate'");
  })();
  database.exec([
    "INSERT OR IGNORE INTO resume_revisions (id, resume_id, revision_number, content_json, change_summary, created_at)",
    "SELECT 'legacy-' || resumes.id, resumes.id, 1, resumes.content_json, 'Initial version', resumes.created_at FROM resumes;",
  ].join(" "));
  const insertAssessment = database.prepare("INSERT OR IGNORE INTO assessments (id, title, competency, duration_minutes, created_at) VALUES (?, ?, ?, ?, ?)");
  for (const assessment of assessmentCatalog) insertAssessment.run(assessment.id, assessment.title, assessment.competency, assessment.durationMinutes, new Date().toISOString());
  return database;
}

function databaseValues(values: SqlValue[] = []) {
  return values.map((value) => value === undefined ? null : value);
}

function postgresQuery(query: string) {
  let parameter = 0;
  return query.replace(/\?/g, () => "$" + (++parameter));
}

class SqliteDatabaseClient implements DatabaseClient {
  readonly dialect = "sqlite" as const;
  private transactionTail: Promise<void> = Promise.resolve();

  constructor(private readonly database: Database.Database) {}

  prepare(query: string): SQLiteCompatibleStatement {
    return this.database.prepare(query) as unknown as SQLiteCompatibleStatement;
  }

  async get<T>(query: string, values: SqlValue[] = []) {
    return this.database.prepare(query).get(...databaseValues(values)) as T | undefined;
  }

  async all<T>(query: string, values: SqlValue[] = []) {
    return this.database.prepare(query).all(...databaseValues(values)) as T[];
  }

  async run(query: string, values: SqlValue[] = []) {
    const result = this.database.prepare(query).run(...databaseValues(values));
    return { changes: result.changes };
  }

  async transaction<T>(work: (transaction: DatabaseClient) => Promise<T>) {
    const previous = this.transactionTail;
    let release: (() => void) | undefined;
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = await work(this);
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    } finally {
      release?.();
    }
  }
}

class PostgresDatabaseClient implements DatabaseClient {
  readonly dialect = "postgres" as const;
  private readyPromise: Promise<void> | undefined;

  constructor(private readonly pool: Pool) {}

  prepare(): never {
    throw new Error("Synchronous database statements are unavailable with Postgres. Use db.get, db.all, or db.run.");
  }

  private async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        const createdAt = new Date().toISOString();
        for (const assessment of assessmentCatalog) {
          await this.pool.query(
            "INSERT INTO assessments (id, title, competency, duration_minutes, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT(id) DO NOTHING",
            [assessment.id, assessment.title, assessment.competency, assessment.durationMinutes, createdAt],
          );
        }
      })();
    }
    return this.readyPromise;
  }

  async get<T>(query: string, values: SqlValue[] = []) {
    await this.ensureReady();
    const result = await this.pool.query(postgresQuery(query), databaseValues(values)) as unknown as { rows: T[] };
    return result.rows[0];
  }

  async all<T>(query: string, values: SqlValue[] = []) {
    await this.ensureReady();
    const result = await this.pool.query(postgresQuery(query), databaseValues(values)) as unknown as { rows: T[] };
    return result.rows;
  }

  async run(query: string, values: SqlValue[] = []) {
    await this.ensureReady();
    const result = await this.pool.query(postgresQuery(query), databaseValues(values));
    return { changes: result.rowCount || 0 };
  }

  async transaction<T>(work: (transaction: DatabaseClient) => Promise<T>) {
    await this.ensureReady();
    const client = await this.pool.connect();
    const transaction: DatabaseClient = {
      dialect: "postgres",
      prepare: () => {
        throw new Error("Synchronous database statements are unavailable with Postgres. Use db.get, db.all, or db.run.");
      },
      get: async <Row>(query: string, values: SqlValue[] = []) => {
        const result = await client.query(postgresQuery(query), databaseValues(values)) as unknown as { rows: Row[] };
        return result.rows[0];
      },
      all: async <Row>(query: string, values: SqlValue[] = []) => {
        const result = await client.query(postgresQuery(query), databaseValues(values)) as unknown as { rows: Row[] };
        return result.rows;
      },
      run: async (query: string, values: SqlValue[] = []) => {
        const result = await client.query(postgresQuery(query), databaseValues(values));
        return { changes: result.rowCount || 0 };
      },
      transaction: async <Result>(nestedWork: (nestedTransaction: DatabaseClient) => Promise<Result>) => nestedWork(transaction),
    };
    try {
      await client.query("BEGIN");
      const result = await work(transaction);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}

function createDatabaseClient(): DatabaseClient {
  if (!usePostgres) {
    const sqlite = (process.env.NODE_ENV !== "test" && globalForDatabase.getResumeSqliteDatabase) || createDatabase();
    globalForDatabase.getResumeDatabase = sqlite;
    if (process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test") globalForDatabase.getResumeSqliteDatabase = sqlite;
    return new SqliteDatabaseClient(sqlite);
  }
  if (!configuredDatabaseUrl) throw new Error("DATABASE_URL is required when DATABASE_DRIVER=postgres.");
  const pool = globalForDatabase.getResumePostgresPool || new Pool({ connectionString: configuredDatabaseUrl, max: 1 });
  globalForDatabase.getResumePostgresPool = pool;
  return new PostgresDatabaseClient(pool);
}

export const db = (process.env.NODE_ENV !== "test" && globalForDatabase.getResumeDatabaseClient) || createDatabaseClient();

if (process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test") globalForDatabase.getResumeDatabaseClient = db;
