const path = require("path");
const fs   = require("fs");

const DB_DIR  = process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, "../data");
const DB_PATH = path.join(DB_DIR, "autofix.db");

let db;
try {
  const Database = require("better-sqlite3");
  fs.mkdirSync(DB_DIR, { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  initTables();
} catch(e) {
  console.warn("Metrics DB not available:", e.message);
  db = null;
}

function initTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fix_attempts (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id       TEXT NOT NULL,
      repo         TEXT NOT NULL,
      branch       TEXT NOT NULL,
      commit_sha   TEXT NOT NULL,
      triggered_by TEXT,
      workflow     TEXT,
      run_url      TEXT,
      status       TEXT NOT NULL DEFAULT 'pending',
      confidence   TEXT,
      explanation  TEXT,
      error_type   TEXT,
      files_fixed  TEXT,
      pr_number    INTEGER,
      pr_url       TEXT,
      error_msg    TEXT,
      tokens_used  INTEGER DEFAULT 0,
      duration_ms  INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now')),
      updated_at   TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS fix_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL,
      phase TEXT NOT NULL,
      message TEXT NOT NULL,
      level TEXT DEFAULT 'info',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (attempt_id) REFERENCES fix_attempts(id)
    );
  `);
}

function createAttempt(data) {
  if (!db) return null;
  const r = db.prepare(`
    INSERT INTO fix_attempts (run_id,repo,branch,commit_sha,triggered_by,workflow,run_url,status)
    VALUES (@run_id,@repo,@branch,@commit_sha,@triggered_by,@workflow,@run_url,'pending')
  `).run({
    run_id: String(data.runId), repo: data.repo, branch: data.branch,
    commit_sha: data.commitSha, triggered_by: data.triggeredBy || "unknown",
    workflow: data.workflowName, run_url: data.runUrl,
  });
  return r.lastInsertRowid;
}

function updateAttempt(id, fields) {
  if (!db || !id) return;
  const allowed = ["status","confidence","explanation","error_type","files_fixed",
                   "pr_number","pr_url","error_msg","tokens_used","duration_ms"];
  const sets = Object.keys(fields).filter(k => allowed.includes(k)).map(k => `${k}=@${k}`).join(",");
  if (!sets) return;
  db.prepare(`UPDATE fix_attempts SET ${sets},updated_at=datetime('now') WHERE id=@id`).run({...fields,id});
}

function addLog(attemptId, phase, message, level="info") {
  if (!db || !attemptId) return;
  db.prepare("INSERT INTO fix_logs (attempt_id,phase,message,level) VALUES (?,?,?,?)").run(attemptId,phase,message,level);
}

function getLogs(attemptId) {
  if (!db) return [];
  return db.prepare("SELECT * FROM fix_logs WHERE attempt_id=? ORDER BY created_at ASC").all(attemptId);
}

function getAllAttempts({ limit=50 }={}) {
  if (!db) return [];
  return db.prepare("SELECT * FROM fix_attempts ORDER BY created_at DESC LIMIT ?").all(limit);
}

function classifyError(errorLog="") {
  const log = errorLog.toLowerCase();
  if (log.includes("syntaxerror") || log.includes("unexpected token")) return "syntax_error";
  if (log.includes("typeerror"))          return "type_error";
  if (log.includes("cannot find module")) return "missing_module";
  if (log.includes("referenceerror"))     return "reference_error";
  if (log.includes("expect(") || log.includes("jest")) return "test_failure";
  if (log.includes("eslint") || log.includes("lint"))  return "lint_error";
  return "unknown";
}

function getMetrics() {
  if (!db) return getMockMetrics();

  const total   = db.prepare("SELECT COUNT(*) as n FROM fix_attempts").get().n;
  const passed  = db.prepare("SELECT COUNT(*) as n FROM fix_attempts WHERE status='pr_opened'").get().n;
  const failed  = db.prepare("SELECT COUNT(*) as n FROM fix_attempts WHERE status IN ('sandbox_fail','ai_failed','error')").get().n;
  const pending = db.prepare("SELECT COUNT(*) as n FROM fix_attempts WHERE status IN ('pending','analyzing')").get().n;
  const successRate = total > 0 ? Math.round((passed/total)*100) : 0;

  const avgDuration = db.prepare("SELECT AVG(duration_ms) as avg FROM fix_attempts WHERE status='pr_opened' AND duration_ms>0").get().avg;
  const tokenData   = db.prepare("SELECT SUM(tokens_used) as t FROM fix_attempts").get();
  const totalTokens = tokenData.t || 0;
  const estimatedCost = ((totalTokens/1_000_000)*3).toFixed(4);

  const byConfidence = db.prepare("SELECT confidence, COUNT(*) as count FROM fix_attempts WHERE confidence IS NOT NULL GROUP BY confidence").all();
  const byErrorType  = db.prepare("SELECT error_type, COUNT(*) as total, SUM(CASE WHEN status='pr_opened' THEN 1 ELSE 0 END) as fixed FROM fix_attempts WHERE error_type IS NOT NULL GROUP BY error_type ORDER BY total DESC").all();
  const byRepo       = db.prepare("SELECT repo, COUNT(*) as total, SUM(CASE WHEN status='pr_opened' THEN 1 ELSE 0 END) as fixed, AVG(CASE WHEN duration_ms>0 THEN duration_ms END) as avg_duration_ms FROM fix_attempts GROUP BY repo ORDER BY total DESC LIMIT 10").all();
  const trend        = db.prepare("SELECT DATE(created_at) as date, COUNT(*) as total, SUM(CASE WHEN status='pr_opened' THEN 1 ELSE 0 END) as fixed FROM fix_attempts WHERE created_at>=datetime('now','-14 days') GROUP BY DATE(created_at) ORDER BY date ASC").all();
  const failureReasons = db.prepare("SELECT error_msg, COUNT(*) as count FROM fix_attempts WHERE status IN ('sandbox_fail','ai_failed','error') AND error_msg IS NOT NULL GROUP BY error_msg ORDER BY count DESC LIMIT 5").all();

  return { total, passed, failed, pending, successRate,
    avgDurationSec: avgDuration ? Math.round(avgDuration/1000) : 0,
    totalTokens, estimatedCost,
    byConfidence, byErrorType, byRepo, trend, failureReasons };
}

function getMockMetrics() {
  return {
    total:24, passed:17, failed:5, pending:2, successRate:71,
    avgDurationSec:48, totalTokens:142000, estimatedCost:"0.4260",
    byConfidence:[{confidence:"high",count:14},{confidence:"medium",count:7},{confidence:"low",count:3}],
    byErrorType:[
      {error_type:"test_failure",total:10,fixed:8},
      {error_type:"syntax_error",total:6,fixed:5},
      {error_type:"type_error",total:4,fixed:3},
      {error_type:"missing_module",total:3,fixed:1},
      {error_type:"lint_error",total:1,fixed:0},
    ],
    byRepo:[
      {repo:"you/my-app",total:12,fixed:9,avg_duration_ms:45000},
      {repo:"you/api",total:8,fixed:6,avg_duration_ms:52000},
      {repo:"you/demo",total:4,fixed:2,avg_duration_ms:38000},
    ],
    trend:[
      {date:"2026-03-14",total:1,fixed:1},{date:"2026-03-15",total:2,fixed:1},
      {date:"2026-03-16",total:0,fixed:0},{date:"2026-03-17",total:3,fixed:2},
      {date:"2026-03-18",total:2,fixed:2},{date:"2026-03-19",total:1,fixed:1},
      {date:"2026-03-20",total:4,fixed:3},{date:"2026-03-21",total:2,fixed:1},
      {date:"2026-03-22",total:1,fixed:1},{date:"2026-03-23",total:3,fixed:2},
      {date:"2026-03-24",total:0,fixed:0},{date:"2026-03-25",total:2,fixed:2},
      {date:"2026-03-26",total:2,fixed:1},{date:"2026-03-27",total:1,fixed:0},
    ],
    failureReasons:[
      {error_msg:"Tests still failing after AI fix",count:3},
      {error_msg:"AI returned no fix",count:2},
    ],
  };
}

module.exports = { createAttempt, updateAttempt, addLog, getLogs, getAllAttempts, getMetrics, classifyError };
