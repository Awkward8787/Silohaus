import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS proxies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  protocol TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  username TEXT,
  password_enc TEXT,
  change_ip_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS proxy_checks (
  id TEXT PRIMARY KEY,
  proxy_id TEXT NOT NULL REFERENCES proxies(id) ON DELETE CASCADE,
  checked_at INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  exit_ip TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  isp TEXT,
  asn TEXT,
  timezone TEXT,
  latitude REAL,
  longitude REAL,
  latency_ms INTEGER,
  protocol TEXT,
  failure_reason TEXT,
  failure_detail TEXT,
  matches_direct INTEGER,
  endpoint TEXT
);
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  body_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS extensions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  path TEXT,
  store_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  icon_color TEXT NOT NULL,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  proxy_id TEXT REFERENCES proxies(id) ON DELETE SET NULL,
  template_id TEXT REFERENCES templates(id) ON DELETE SET NULL,
  start_pages TEXT NOT NULL,
  open_check INTEGER NOT NULL DEFAULT 1,
  bookmarks TEXT NOT NULL,
  storage_json TEXT NOT NULL,
  fingerprint_json TEXT NOT NULL,
  password_enc TEXT,
  require_proxy TEXT NOT NULL DEFAULT 'inherit',
  protect_from_api INTEGER NOT NULL DEFAULT 0,
  launch_switches TEXT NOT NULL DEFAULT '',
  trashed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_launch_at INTEGER,
  launch_count INTEGER NOT NULL DEFAULT 0,
  one_time INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  cookies_enc TEXT,
  cookie_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS profile_tags (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, tag_id)
);
CREATE TABLE IF NOT EXISTS profile_extensions (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  extension_id TEXT NOT NULL REFERENCES extensions(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, extension_id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS profiles_trashed ON profiles(trashed_at);
CREATE INDEX IF NOT EXISTS checks_proxy ON proxy_checks(proxy_id, checked_at);
`

export function openDatabase(filename: string): DatabaseSync {
  const db = new DatabaseSync(filename)
  db.exec('PRAGMA foreign_keys = ON')
  migrate(db)
  return db
}

export function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (row.user_version >= 1) return
  db.exec(SCHEMA)
  db.exec('PRAGMA user_version = 1')
}
