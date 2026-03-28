const { MongoClient } = require("mongodb");

const MONGO_URI = process.env.MONGODB_URI;
const DB_NAME   = process.env.MONGODB_DB || "autofix";

let client = null;
let db     = null;

// ── Connect ───────────────────────────────────────────────────
async function connect() {
  if (db) return db; // already connected

  if (!MONGO_URI) {
    console.warn("⚠️  MONGODB_URI not set — using mock data");
    return null;
  }

  try {
    client = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS:         10000,
    });
    await client.connect();
    db = client.db(DB_NAME);

    // Create indexes on first connect
    await db.collection("attempts").createIndex({ runId: 1 });
    await db.collection("attempts").createIndex({ repo: 1 });
    await db.collection("attempts").createIndex({ createdAt: -1 });
    await db.collection("logs").createIndex({ attemptId: 1 });

    console.log("✅ MongoDB connected:", DB_NAME);
    return db;
  } catch(err) {
    console.error("❌ MongoDB connection failed:", err.message);
    return null;
  }
}

// ── Graceful shutdown ─────────────────────────────────────────
process.on("SIGINT",  async () => { await client?.close(); process.exit(0); });
process.on("SIGTERM", async () => { await client?.close(); process.exit(0); });

function getDb() { return db; }

module.exports = { connect, getDb };
