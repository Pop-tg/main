import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Each entry is one schema version. Append new versions; never edit old ones.
const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS domains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hostname TEXT NOT NULL UNIQUE,
      root_redirect TEXT,
      not_found_url TEXT,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain TEXT NOT NULL DEFAULT '*',
      slug TEXT NOT NULL COLLATE NOCASE,
      url TEXT NOT NULL,
      title TEXT,
      redirect_type INTEGER NOT NULL DEFAULT 302,
      password_hash TEXT,
      expires_at INTEGER,
      expired_url TEXT,
      max_clicks INTEGER,
      clicks INTEGER NOT NULL DEFAULT 0,
      disabled INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '',
      og_title TEXT,
      og_description TEXT,
      og_image TEXT,
      rules TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (domain, slug)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_links_created ON links (created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS clicks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
      ts INTEGER NOT NULL,
      country TEXT,
      referrer TEXT,
      device TEXT,
      browser TEXT,
      os TEXT,
      is_bot INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_clicks_link_ts ON clicks (link_id, ts)`,
    `CREATE INDEX IF NOT EXISTS idx_clicks_ts ON clicks (ts)`,
    `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS reset_tokens (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS api_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      prefix TEXT NOT NULL,
      last_used_at INTEGER,
      created_at INTEGER NOT NULL
    )`,
  ],
  [
    `DELETE FROM sessions`,
    `DELETE FROM settings WHERE key IN ('admin_password', 'admin_email')`,
    `DROP TABLE reset_tokens`,
    `CREATE TABLE oidc_flows (
      id TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      nonce TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
  ],
];

export function openDatabase(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.transaction(() => {
    const { user_version } = db.query<{ user_version: number }, []>("PRAGMA user_version").get()!;
    if (user_version > MIGRATIONS.length) throw new Error("Database is newer than this version of pop.tg");
    for (const statements of MIGRATIONS.slice(user_version)) {
      for (const statement of statements) db.exec(statement);
    }
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  }).immediate();
  return db;
}

export function prune(db: Database, retentionDays: number) {
  const now = Date.now();
  db.query("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  db.query("DELETE FROM oidc_flows WHERE expires_at <= ?").run(now);
  if (retentionDays > 0) db.query("DELETE FROM clicks WHERE ts < ?").run(now - retentionDays * 86_400_000);
}
