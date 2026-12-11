import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'learner',
        created_at TEXT NOT NULL
      );

      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX sessions_user_idx ON sessions(user_id);

      CREATE TABLE progress_snapshots (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        payload TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE weekly_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        week INTEGER NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX weekly_reports_user_week_idx ON weekly_reports(user_id, week);

      CREATE TABLE course_drafts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id TEXT NOT NULL,
        week INTEGER NOT NULL,
        status TEXT NOT NULL,
        markdown TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL DEFAULT '{}',
        audit TEXT NOT NULL DEFAULT '{}',
        provider TEXT,
        model TEXT,
        prompt_version TEXT,
        revision INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX course_drafts_status_idx ON course_drafts(status, week);

      CREATE TABLE course_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id TEXT NOT NULL,
        week INTEGER NOT NULL,
        version INTEGER NOT NULL,
        status TEXT NOT NULL,
        markdown TEXT NOT NULL,
        payload TEXT NOT NULL,
        audit TEXT NOT NULL,
        model TEXT,
        prompt_version TEXT,
        checksum TEXT NOT NULL,
        created_at TEXT NOT NULL,
        published_at TEXT,
        published_by INTEGER,
        UNIQUE(course_id, version)
      );
      CREATE INDEX course_versions_current_idx ON course_versions(course_id, status);

      CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        actor TEXT,
        action TEXT NOT NULL,
        target TEXT,
        detail TEXT
      );
    `
  }
];

export function nowIso() {
  return new Date().toISOString();
}

export function openDatabase(file = ":memory:") {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  if (file !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
  }
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  const applied = new Set(db.prepare("SELECT version FROM schema_migrations").all().map((row) => row.version));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)").run(migration.version, nowIso());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

export function audit(db, { actor = null, action, target = null, detail = null }) {
  db.prepare("INSERT INTO audit_log(at, actor, action, target, detail) VALUES(?, ?, ?, ?, ?)").run(
    nowIso(),
    actor,
    action,
    target,
    detail == null ? null : JSON.stringify(detail)
  );
}

/** 读取最近的审计记录，用于管理与排障。 */
export function recentAudit(db, limit = 50) {
  return db
    .prepare("SELECT id, at, actor, action, target, detail FROM audit_log ORDER BY id DESC LIMIT ?")
    .all(limit)
    .map((row) => ({ ...row, detail: row.detail ? safeJson(row.detail) : null }));
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
