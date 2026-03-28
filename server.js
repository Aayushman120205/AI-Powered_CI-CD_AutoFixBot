require("dotenv").config();
const express    = require("express");
const crypto     = require("crypto");
const { connect } = require("./db/mongo");
const { handleWorkflowFailed } = require("./handlers/workflowHandler");

const app    = express();
const PORT   = process.env.PORT || 3000;
const SECRET = process.env.GITHUB_WEBHOOK_SECRET || "mysupersecretkey123";

app.use(express.json({ verify: (req, _, buf) => { req.rawBody = buf; } }));

function verifySignature(req) {
  const sig = req.headers["x-hub-signature-256"];
  if (!sig) {
    console.log("❌ Missing signature");
    return false;
  }

  const hmac = crypto.createHmac("sha256", SECRET);
  const digest = "sha256=" + hmac.update(req.rawBody).digest("hex");

  // 🔍 Debug logs (add once)
  console.log("SIG:", sig);
  console.log("DIGEST:", digest);

  if (sig.length !== digest.length) return false;

  return crypto.timingSafeEqual(
    Buffer.from(sig),
    Buffer.from(digest)
  );
}

// Webhook
app.post("/webhook", (req, res) => {
  if (!verifySignature(req)) return res.status(401).json({ error: "Invalid signature" });
  const event   = req.headers["x-github-event"];
  const payload = req.body;
  if (payload.sender?.login === "github-actions[bot]") {
    console.log("Skipping bot-triggered event");
    return res.status(200).send("Skipped bot event");
  }
  if (event === "workflow_run" && payload.action === "completed") {
    if (payload.workflow_run.conclusion === "failure") {
      handleWorkflowFailed(payload);
      return res.status(200).json({ status: "fix triggered" });
    }
    return res.status(200).json({ status: "passed" });
  }
  res.status(200).json({ status: "ignored" });
});

// Dashboard & Metrics
try { app.use("/dashboard", require("./dashboard/dashboard")); } catch(e) {}
try { app.use("/metrics",   require("./metrics/metricsPage")); } catch(e) {}

// Health
app.get("/health", (req, res) => res.json({
  status: "ok", uptime: Math.floor(process.uptime()), time: new Date().toISOString()
}));
app.get("/", (req, res) => res.redirect("/dashboard"));

// ── Start: connect MongoDB first, then listen ─────────────────
async function start() {
  await connect(); // connects MongoDB, safe to fail (uses mock data)
  app.listen(PORT, () => {
    console.log(`\n🚀 AutoFix Bot on port ${PORT}`);
    console.log(`📊 Dashboard : http://localhost:${PORT}/dashboard`);
    console.log(`📈 Metrics   : http://localhost:${PORT}/metrics`);
    console.log(`🏥 Health    : http://localhost:${PORT}/health\n`);
  });
}

start();
