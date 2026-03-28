const { ObjectId } = require("mongodb");
const { getDb }    = require("./mongo");

// ── Attempts ──────────────────────────────────────────────────

async function createAttempt(data) {
  const db = getDb();
  if (!db) return null;

  const doc = {
    runId:        String(data.runId),
    repo:         data.repo,
    branch:       data.branch,
    commitSha:    data.commitSha,
    triggeredBy:  data.triggeredBy || "unknown",
    workflow:     data.workflowName,
    runUrl:       data.runUrl,
    status:       "pending",   // pending | analyzing | pr_opened | sandbox_fail | ai_failed | error
    confidence:   null,
    explanation:  null,
    errorType:    null,
    filesFixed:   [],
    prNumber:     null,
    prUrl:        null,
    errorMsg:     null,
    tokensUsed:   0,
    durationMs:   0,
    createdAt:    new Date(),
    updatedAt:    new Date(),
  };

  const result = await db.collection("attempts").insertOne(doc);
  return result.insertedId; // MongoDB ObjectId
}

async function updateAttempt(id, fields) {
  const db = getDb();
  if (!db || !id) return;

  const allowed = ["status","confidence","explanation","errorType",
                   "filesFixed","prNumber","prUrl","errorMsg","tokensUsed","durationMs"];

  const update = {};
  for (const key of allowed) {
    if (fields[key] !== undefined) update[key] = fields[key];
  }
  update.updatedAt = new Date();

  await db.collection("attempts").updateOne(
    { _id: new ObjectId(id) },
    { $set: update }
  );
}

async function getAllAttempts({ limit = 50, repo } = {}) {
  const db = getDb();
  if (!db) return [];

  const filter = repo ? { repo } : {};
  return db.collection("attempts")
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

// ── Logs ──────────────────────────────────────────────────────

async function addLog(attemptId, phase, message, level = "info") {
  const db = getDb();
  if (!db || !attemptId) return;

  await db.collection("logs").insertOne({
    attemptId: new ObjectId(attemptId),
    phase,
    message,
    level,
    createdAt: new Date(),
  });
}

async function getLogs(attemptId) {
  const db = getDb();
  if (!db) return [];

  return db.collection("logs")
    .find({ attemptId: new ObjectId(attemptId) })
    .sort({ createdAt: 1 })
    .toArray();
}

// ── Metrics ───────────────────────────────────────────────────

async function getMetrics() {
  const db = getDb();
  if (!db) return getMockMetrics();

  const col = db.collection("attempts");

  // Totals
  const total   = await col.countDocuments();
  const passed  = await col.countDocuments({ status: "pr_opened" });
  const failed  = await col.countDocuments({ status: { $in: ["sandbox_fail","ai_failed","error"] } });
  const pending = await col.countDocuments({ status: { $in: ["pending","analyzing"] } });
  const successRate = total > 0 ? Math.round((passed / total) * 100) : 0;

  // Avg fix duration
  const durationAgg = await col.aggregate([
    { $match: { status: "pr_opened", durationMs: { $gt: 0 } } },
    { $group: { _id: null, avg: { $avg: "$durationMs" } } }
  ]).toArray();
  const avgDurationSec = durationAgg[0] ? Math.round(durationAgg[0].avg / 1000) : 0;

  // Token cost
  const tokenAgg = await col.aggregate([
    { $group: { _id: null, total: { $sum: "$tokensUsed" } } }
  ]).toArray();
  const totalTokens   = tokenAgg[0]?.total || 0;
  const estimatedCost = ((totalTokens / 1_000_000) * 3).toFixed(4);

  // By confidence
  const byConfidence = await col.aggregate([
    { $match: { confidence: { $ne: null } } },
    { $group: { _id: "$confidence", count: { $sum: 1 } } },
    { $project: { confidence: "$_id", count: 1, _id: 0 } }
  ]).toArray();

  // By error type
  const byErrorType = await col.aggregate([
    { $match: { errorType: { $ne: null } } },
    { $group: {
      _id:   "$errorType",
      total: { $sum: 1 },
      fixed: { $sum: { $cond: [{ $eq: ["$status","pr_opened"] }, 1, 0] } }
    }},
    { $project: { error_type: "$_id", total: 1, fixed: 1, _id: 0 } },
    { $sort: { total: -1 } }
  ]).toArray();

  // By repo
  const byRepo = await col.aggregate([
    { $group: {
      _id:              "$repo",
      total:            { $sum: 1 },
      fixed:            { $sum: { $cond: [{ $eq: ["$status","pr_opened"] }, 1, 0] } },
      avg_duration_ms:  { $avg: { $cond: [{ $gt: ["$durationMs",0] }, "$durationMs", null] } }
    }},
    { $project: { repo: "$_id", total: 1, fixed: 1, avg_duration_ms: 1, _id: 0 } },
    { $sort: { total: -1 } },
    { $limit: 10 }
  ]).toArray();

  // 14-day trend
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const trend = await col.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: {
      _id:   { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
      total: { $sum: 1 },
      fixed: { $sum: { $cond: [{ $eq: ["$status","pr_opened"] }, 1, 0] } }
    }},
    { $project: { date: "$_id", total: 1, fixed: 1, _id: 0 } },
    { $sort: { date: 1 } }
  ]).toArray();

  // Top failure reasons
  const failureReasons = await col.aggregate([
    { $match: { status: { $in: ["sandbox_fail","ai_failed","error"] }, errorMsg: { $ne: null } } },
    { $group: { _id: "$errorMsg", count: { $sum: 1 } } },
    { $project: { error_msg: "$_id", count: 1, _id: 0 } },
    { $sort: { count: -1 } },
    { $limit: 5 }
  ]).toArray();

  return {
    total, passed, failed, pending, successRate,
    avgDurationSec, totalTokens, estimatedCost,
    byConfidence, byErrorType, byRepo,

  // ✅ FIX: rename trend → recent
    recent: trend,

    failureReasons,
  };
}

// ── Error classifier ──────────────────────────────────────────
function classifyError(log = "") {
  const l = log.toLowerCase();
  if (l.includes("syntaxerror") || l.includes("unexpected token")) return "syntax_error";
  if (l.includes("typeerror"))           return "type_error";
  if (l.includes("cannot find module"))  return "missing_module";
  if (l.includes("referenceerror"))      return "reference_error";
  if (l.includes("expect(") || l.includes("jest")) return "test_failure";
  if (l.includes("eslint") || l.includes("lint"))  return "lint_error";
  return "unknown";
}

// ── Mock data ─────────────────────────────────────────────────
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
    ],
    byRepo:[
      {repo:"you/my-app",total:12,fixed:9,avg_duration_ms:45000},
      {repo:"you/api",total:8,fixed:6,avg_duration_ms:52000},
    ],
    trend:[
      {date:"2026-03-14",total:1,fixed:1},{date:"2026-03-15",total:2,fixed:1},
      {date:"2026-03-17",total:3,fixed:2},{date:"2026-03-18",total:2,fixed:2},
      {date:"2026-03-20",total:4,fixed:3},{date:"2026-03-22",total:1,fixed:1},
      {date:"2026-03-25",total:2,fixed:2},{date:"2026-03-27",total:1,fixed:0},
    ],
    failureReasons:[
      {error_msg:"Tests still failing after AI fix",count:3},
      {error_msg:"AI returned no fix",count:2},
    ],
  };
}

module.exports = { createAttempt, updateAttempt, getAllAttempts, addLog, getLogs, getMetrics, classifyError };
