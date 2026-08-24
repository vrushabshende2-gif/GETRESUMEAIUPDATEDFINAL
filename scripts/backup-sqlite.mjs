import { existsSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import Database from "better-sqlite3";

const sourcePath = resolve(process.env.DATABASE_PATH || "data/getresume.db");
const backupDirectory = resolve(process.env.DATABASE_BACKUP_DIR || "backups");

if (!existsSync(sourcePath)) {
  console.error("Database file not found: " + sourcePath);
  process.exit(1);
}

mkdirSync(backupDirectory, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const targetPath = join(backupDirectory, basename(sourcePath, ".db") + "-" + stamp + ".db");
const database = new Database(sourcePath, { fileMustExist: true, readonly: true });

try {
  await database.backup(targetPath);
  console.log("SQLite backup created at " + targetPath);
} finally {
  database.close();
}
