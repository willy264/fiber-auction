// SQLite storage for the monitor (node:sqlite, no dependencies). Default file: .data/monitor/monitor.db
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const OR_COLS = ["ts_utc", "model_slug", "provider_name", "tag", "service_tier", "status", "uptime_last_5m",
  "uptime_last_30m", "uptime_last_1d", "latency_last_30m", "throughput_last_30m", "price_prompt", "price_completion"];
const SP_COLS = ["ts_utc", "provider", "component", "component_status", "open_incident_ids", "incident_impact"];

export function openDb(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS openrouter_endpoints (
      id INTEGER PRIMARY KEY, ts_utc TEXT NOT NULL, model_slug TEXT NOT NULL, provider_name TEXT, tag TEXT,
      service_tier TEXT, status INTEGER, uptime_last_5m REAL, uptime_last_30m REAL, uptime_last_1d REAL,
      latency_last_30m REAL, throughput_last_30m REAL, price_prompt REAL, price_completion REAL);
    CREATE INDEX IF NOT EXISTS or_ts ON openrouter_endpoints(ts_utc);
    CREATE TABLE IF NOT EXISTS statuspage (
      id INTEGER PRIMARY KEY, ts_utc TEXT NOT NULL, provider TEXT NOT NULL, component TEXT NOT NULL,
      component_status TEXT, open_incident_ids TEXT, incident_impact TEXT);
    CREATE INDEX IF NOT EXISTS sp_ts ON statuspage(ts_utc);
    -- one row per fetch attempt, so gaps and errors are visible in the report
    CREATE TABLE IF NOT EXISTS fetch_log (
      id INTEGER PRIMARY KEY, ts_utc TEXT NOT NULL, source TEXT NOT NULL, ok INTEGER NOT NULL, rows INTEGER, error TEXT);
  `);
  return db;
}

function inserter(db, table, cols) {
  const stmt = db.prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`);
  return (rows) => {
    db.exec("BEGIN");
    try {
      for (const r of rows) stmt.run(...cols.map((c) => r[c] ?? null));
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
}

export const insertOpenRouter = (db, rows) => inserter(db, "openrouter_endpoints", OR_COLS)(rows);
export const insertStatuspage = (db, rows) => inserter(db, "statuspage", SP_COLS)(rows);
export const logFetch = (db, { ts_utc, source, ok, rows = null, error = null }) =>
  db.prepare("INSERT INTO fetch_log (ts_utc, source, ok, rows, error) VALUES (?,?,?,?,?)").run(ts_utc, source, ok ? 1 : 0, rows, error);

export const readOpenRouter = (db) => db.prepare(`SELECT ${OR_COLS.join(",")} FROM openrouter_endpoints ORDER BY ts_utc`).all();
export const readStatuspage = (db) => db.prepare(`SELECT ${SP_COLS.join(",")} FROM statuspage ORDER BY ts_utc`).all();
export const fetchErrorCount = (db) => db.prepare("SELECT COUNT(*) AS n FROM fetch_log WHERE ok = 0").get().n;
export const lastPollMs = (db) => {
  const ts = db.prepare("SELECT MAX(ts_utc) AS ts FROM fetch_log").get().ts;
  return ts ? Date.parse(ts) : null;
};
