const express = require("express");
const router  = express.Router();

let db;
try {
  db = require("../db/database");
} catch(e) {
  // DB not set up yet — use mock data
  db = null;
}

function getMockData() {
  return {
    metrics: { total: 12, passed: 8, failed: 3, pending: 1, successRate: 67,
      byRepo: [{ repo: "you/my-app", total: 7, fixed: 5 }, { repo: "you/api", total: 5, fixed: 3 }],
      recent: [
        { date: "2026-03-21", total: 2, fixed: 1 },
        { date: "2026-03-22", total: 1, fixed: 1 },
        { date: "2026-03-23", total: 3, fixed: 2 },
        { date: "2026-03-24", total: 0, fixed: 0 },
        { date: "2026-03-25", total: 2, fixed: 2 },
        { date: "2026-03-26", total: 3, fixed: 2 },
        { date: "2026-03-27", total: 1, fixed: 0 },
      ]
    },
    attempts: [
      { id:1, commit_sha:"a1b2c3d", repo:"you/my-app", branch:"main", status:"pr_opened",    confidence:"high",   triggered_by:"you", workflow:"CI", pr_number:5,  pr_url:"#", created_at: new Date(Date.now()-3600000).toISOString() },
      { id:2, commit_sha:"e4f5g6h", repo:"you/my-app", branch:"dev",  status:"sandbox_fail", confidence:"medium", triggered_by:"you", workflow:"CI", pr_number:null,pr_url:null,created_at: new Date(Date.now()-7200000).toISOString() },
      { id:3, commit_sha:"i7j8k9l", repo:"you/api",    branch:"main", status:"pr_opened",    confidence:"high",   triggered_by:"you", workflow:"CI", pr_number:3,  pr_url:"#", created_at: new Date(Date.now()-86400000).toISOString() },
      { id:4, commit_sha:"m1n2o3p", repo:"you/api",    branch:"feat", status:"ai_failed",    confidence:null,     triggered_by:"you", workflow:"CI", pr_number:null,pr_url:null,created_at: new Date(Date.now()-172800000).toISOString() },
      { id:5, commit_sha:"q4r5s6t", repo:"you/my-app", branch:"main", status:"pr_opened",    confidence:"low",    triggered_by:"you", workflow:"CI", pr_number:2,  pr_url:"#", created_at: new Date(Date.now()-259200000).toISOString() },
    ]
  };
}

// ── Main Dashboard ────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const metrics = await db.getMetrics();
    const attempts = await db.getAllAttempts({ limit: 20 });
    res.send(buildHTML(metrics, attempts));
  } catch (err) {
    console.error("Dashboard error:", err);
    const { metrics, attempts } = getMockData();
    res.send(buildHTML(metrics, attempts));
  }
});

// ── Log API ───────────────────────────────────────────────────
router.get("/logs/:id", async (req, res) => {
  if (!db) return res.json([]);
  try {
    const logs = await db.getLogs(req.params.id);
    res.json(logs);
  } catch (err) {
    res.json([]);
  }
});

// ── Metrics API ───────────────────────────────────────────────
router.get("/api/metrics", async (req, res) => {
  try {
    const metrics = await db.getMetrics();
    res.json(metrics);
  } catch (err) {
    res.json(getMockData().metrics);
  }
});

// ── HTML Builder ──────────────────────────────────────────────
function buildHTML(metrics, attempts) {
  metrics = metrics || {};
  attempts = Array.isArray(attempts) ? attempts : [];

  metrics.recent = Array.isArray(metrics.recent) ? metrics.recent : [];
  metrics.byRepo = Array.isArray(metrics.byRepo) ? metrics.byRepo : [];
  const statusConfig = {
    pr_opened:    { icon:"✅", color:"#10b981", bg:"#10b98115", label:"PR Opened"      },
    sandbox_fail: { icon:"❌", color:"#ef4444", bg:"#ef444415", label:"Sandbox Failed" },
    ai_failed:    { icon:"🤖", color:"#f59e0b", bg:"#f59e0b15", label:"AI Failed"      },
    analyzing:    { icon:"⚡", color:"#6366f1", bg:"#6366f115", label:"Analyzing"      },
    pending:      { icon:"⏳", color:"#94a3b8", bg:"#94a3b815", label:"Pending"        },
    error:        { icon:"💥", color:"#ef4444", bg:"#ef444415", label:"Error"          },
  };

  const badge = (status) => {
    const c = statusConfig[status] || { icon:"❓", color:"#94a3b8", bg:"#94a3b815", label: status };
    return `<span style="background:${c.bg};color:${c.color};padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.3px">${c.icon} ${c.label}</span>`;
  };

  const confBadge = (c) => {
    if (!c) return '<span style="color:#475569">—</span>';
    const colors = { high:"#10b981", medium:"#f59e0b", low:"#ef4444" };
    return `<span style="color:${colors[c]||'#94a3b8'};font-weight:700;font-size:12px">${c.toUpperCase()}</span>`;
  };

  const timeAgo = (iso) => {
    const diff = Math.floor((Date.now() - new Date(iso)) / 1000);
    if (diff < 60)   return `${diff}s ago`;
    if (diff < 3600) return `${Math.floor(diff/60)}m ago`;
    if (diff < 86400)return `${Math.floor(diff/3600)}h ago`;
    return `${Math.floor(diff/86400)}d ago`;
  };

  const rows = (attempts || []).map(a => `
    <tr class="trow" onclick="loadLogs(${a.id}, '${a.commit_sha?.slice(0,7)} — ${a.repo}')">
      <td><code style="background:#0f172a;padding:2px 7px;border-radius:4px;font-size:12px;color:#818cf8">${a.commit_sha?.slice(0,7)}</code></td>
      <td style="color:#cbd5e1;font-size:13px">${a.repo}</td>
      <td><span style="background:#1e293b;padding:2px 8px;border-radius:4px;font-size:11px;color:#94a3b8">${a.branch}</span></td>
      <td>${badge(a.status)}</td>
      <td>${confBadge(a.confidence)}</td>
      <td style="color:#64748b;font-size:12px">@${a.triggered_by || '—'}</td>
      <td>${a.pr_url ? `<a href="${a.pr_url}" target="_blank" style="color:#818cf8;font-size:12px;text-decoration:none;font-weight:600">PR #${a.pr_number} ↗</a>` : '<span style="color:#334155">—</span>'}</td>
      <td style="color:#475569;font-size:12px">${timeAgo(a.created_at)}</td>
    </tr>`).join("");

  // Sparkline bar chart data
  const maxVal = Math.max(...(metrics.recent || []).map(d => d.total || 0), 1);
  const bars = metrics.recent.map(d => {
    const h = Math.round((d.total / maxVal) * 48);
    const hf = Math.round((d.fixed / maxVal) * 48);
    const day = new Date(d.date).toLocaleDateString("en", { weekday:"short" });
    return `
      <div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1">
        <div style="display:flex;flex-direction:column;justify-content:flex-end;height:48px;gap:1px;width:100%;align-items:center">
          <div style="width:70%;background:#6366f1;border-radius:2px 2px 0 0;height:${h}px;min-height:${d.total?2:0}px;position:relative">
            <div style="position:absolute;bottom:0;left:0;right:0;background:#10b981;border-radius:2px 2px 0 0;height:${hf}px;min-height:${d.fixed?2:0}px"></div>
          </div>
        </div>
        <span style="font-size:10px;color:#475569">${day}</span>
      </div>`;
  }).join("");

  const repoRows = (metrics.byRepo || []).map(r => {
    const pct = r.total > 0 ? Math.round((r.fixed/r.total)*100) : 0;
    const color = pct >= 70 ? "#10b981" : pct >= 40 ? "#f59e0b" : "#ef4444";
    return `
      <div style="padding:10px 0;border-bottom:1px solid #1e293b">
        <div style="display:flex;justify-content:space-between;margin-bottom:6px">
          <span style="color:#cbd5e1;font-size:13px">${r.repo}</span>
          <span style="color:${color};font-size:12px;font-weight:700">${pct}%</span>
        </div>
        <div style="background:#0f172a;border-radius:999px;height:4px;overflow:hidden">
          <div style="background:${color};height:100%;width:${pct}%;border-radius:999px;transition:width 1s ease"></div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:4px">
          <span style="color:#475569;font-size:11px">${r.total} attempts</span>
          <span style="color:#475569;font-size:11px">${r.fixed} fixed</span>
        </div>
      </div>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>AutoFix Bot</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:#0a0f1e;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;min-height:100vh}
  .card{background:#111827;border:1px solid #1e293b;border-radius:14px;padding:20px}
  .trow{border-bottom:1px solid #1e293b;cursor:pointer;transition:background .15s}
  .trow:hover{background:#1e293b}
  .trow td{padding:13px 14px;vertical-align:middle}
  #log-panel{display:none;animation:fadeIn .2s ease}
  @keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  .log-line{padding:5px 0;font-size:12px;border-bottom:1px solid #1e293b20;line-height:1.5}
  ::-webkit-scrollbar{width:4px}
  ::-webkit-scrollbar-thumb{background:#334155;border-radius:2px}
  @keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
  @keyframes spin{to{transform:rotate(360deg)}}
</style>
</head>
<body>

<!-- ── Navbar ── -->
<div style="background:#111827;border-bottom:1px solid #1e293b;padding:14px 28px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:100">
  <div style="display:flex;align-items:center;gap:10px">
    <div style="background:linear-gradient(135deg,#6366f1,#8b5cf6);width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px">🤖</div>
    <div>
      <div style="font-weight:700;font-size:16px;letter-spacing:-0.3px">AutoFix Bot</div>
      <div style="color:#475569;font-size:11px">AI-powered self-healing CI/CD</div>
    </div>
  </div>
  <div style="display:flex;align-items:center;gap:16px">
    <div style="display:flex;align-items:center;gap:6px">
      <div style="width:7px;height:7px;background:#10b981;border-radius:50%;animation:pulse 2s infinite"></div>
      <span style="color:#10b981;font-size:12px;font-weight:600">LIVE</span>
    </div>
    <button onclick="location.reload()" style="background:#1e293b;border:1px solid #334155;color:#94a3b8;padding:6px 14px;border-radius:7px;cursor:pointer;font-size:12px">↻ Refresh</button>
  </div>
</div>

<div style="padding:24px 28px;max-width:1400px;margin:0 auto">

  <!-- ── Stat Cards ── -->
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:20px">
    ${[
      { label:"Total Attempts", value: metrics.total,       color:"#818cf8", icon:"🔁" },
      { label:"PRs Opened",     value: metrics.passed,      color:"#10b981", icon:"✅" },
      { label:"Failed",         value: metrics.failed,      color:"#ef4444", icon:"❌" },
      { label:"Success Rate",   value: metrics.successRate+"%", color: metrics.successRate >= 60 ? "#10b981" : "#f59e0b", icon:"📈" },
    ].map(s => `
      <div class="card" style="display:flex;align-items:center;gap:14px">
        <div style="font-size:28px">${s.icon}</div>
        <div>
          <div style="font-size:28px;font-weight:800;color:${s.color};line-height:1">${s.value}</div>
          <div style="color:#475569;font-size:12px;margin-top:3px">${s.label}</div>
        </div>
      </div>`).join("")}
  </div>

  <div style="display:grid;grid-template-columns:1fr 300px;gap:16px">

    <!-- ── Left column ── -->
    <div style="display:flex;flex-direction:column;gap:16px">

      <!-- Attempts Table -->
      <div class="card" style="padding:0;overflow:hidden">
        <div style="padding:16px 18px;border-bottom:1px solid #1e293b;display:flex;justify-content:space-between;align-items:center">
          <span style="font-weight:700;font-size:15px">Fix Attempts</span>
          <span style="color:#475569;font-size:12px">Click a row to view logs</span>
        </div>
        <div style="overflow-x:auto">
          <table style="width:100%;border-collapse:collapse">
            <thead>
              <tr style="border-bottom:1px solid #1e293b">
                ${["COMMIT","REPO","BRANCH","STATUS","CONFIDENCE","AUTHOR","PR","TIME"].map(h =>
                  `<th style="padding:10px 14px;text-align:left;color:#334155;font-size:11px;font-weight:700;letter-spacing:.5px">${h}</th>`
                ).join("")}
              </tr>
            </thead>
            <tbody>
              ${rows || `<tr><td colspan="8" style="padding:40px;text-align:center;color:#334155">
                <div style="font-size:32px;margin-bottom:8px">👀</div>
                <div>Waiting for a CI failure...</div>
                <div style="font-size:12px;margin-top:4px;color:#1e293b">Break a build to see the magic</div>
              </td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Log Panel -->
      <div id="log-panel" class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
          <div>
            <div style="font-weight:700;font-size:14px">📋 Fix Logs</div>
            <div id="log-title" style="color:#475569;font-size:12px;margin-top:2px"></div>
          </div>
          <button onclick="document.getElementById('log-panel').style.display='none'" 
            style="background:#1e293b;border:1px solid #334155;color:#94a3b8;width:28px;height:28px;border-radius:6px;cursor:pointer;font-size:14px">✕</button>
        </div>
        <div id="log-content" style="max-height:280px;overflow-y:auto;background:#0a0f1e;border-radius:8px;padding:12px"></div>
      </div>
    </div>

    <!-- ── Right column ── -->
    <div style="display:flex;flex-direction:column;gap:16px">

      <!-- Sparkline -->
      <div class="card">
        <div style="font-weight:700;font-size:14px;margin-bottom:4px">📊 Last 7 Days</div>
        <div style="color:#475569;font-size:11px;margin-bottom:14px;display:flex;gap:12px">
          <span><span style="display:inline-block;width:8px;height:8px;background:#10b981;border-radius:1px;margin-right:4px"></span>Fixed</span>
          <span><span style="display:inline-block;width:8px;height:8px;background:#6366f1;border-radius:1px;margin-right:4px"></span>Total</span>
        </div>
        <div style="display:flex;align-items:flex-end;gap:4px;height:60px">${bars}</div>
      </div>

      <!-- By Repo -->
      <div class="card">
        <div style="font-weight:700;font-size:14px;margin-bottom:12px">📁 By Repository</div>
        ${repoRows || '<div style="color:#334155;font-size:13px">No data yet</div>'}
      </div>

      <!-- Quick Setup -->
      <div class="card" style="background:linear-gradient(135deg,#1e1b4b,#111827);border-color:#312e81">
        <div style="font-weight:700;font-size:14px;margin-bottom:10px">⚡ Connect a Repo</div>
        <div style="color:#818cf8;font-size:12px;line-height:2">
          1. Add <code style="background:#0f172a;padding:1px 5px;border-radius:3px">AUTOFIX_WEBHOOK_URL</code> secret<br>
          2. Copy <code style="background:#0f172a;padding:1px 5px;border-radius:3px">autofix-trigger.yml</code> to <code style="background:#0f172a;padding:1px 5px;border-radius:3px">.github/workflows/</code><br>
          3. Push a breaking change 🔥
        </div>
      </div>

    </div>
  </div>
</div>

<script>
const phaseColors = { webhook:"#6366f1", ai:"#8b5cf6", sandbox:"#f59e0b", pr:"#10b981" };
const levelColors = { info:"#94a3b8", error:"#ef4444", warn:"#f59e0b" };

async function loadLogs(id, title) {
  const panel   = document.getElementById('log-panel');
  const content = document.getElementById('log-content');
  document.getElementById('log-title').textContent = title;
  panel.style.display = 'block';
  content.innerHTML = '<div style="color:#334155;padding:8px;font-family:monospace">Loading...</div>';

  try {
    const res  = await fetch('/dashboard/logs/' + id);
    const logs = await res.json();

    if (!logs.length) {
      content.innerHTML = '<div style="color:#334155;padding:8px;font-family:monospace">No logs recorded.</div>';
      return;
    }

    content.innerHTML = logs.map(l => {
      const t     = new Date(l.created_at).toLocaleTimeString();
      const pc    = phaseColors[l.phase] || '#94a3b8';
      const lc    = levelColors[l.level] || '#94a3b8';
      return \`<div class="log-line">
        <span style="color:#334155">\${t}</span>
        <span style="color:\${pc};margin:0 6px;font-weight:600">[\${l.phase}]</span>
        <span style="color:\${lc}">\${l.message}</span>
      </div>\`;
    }).join('');

    panel.scrollIntoView({ behavior:'smooth', block:'nearest' });
  } catch(e) {
    content.innerHTML = '<div style="color:#ef4444;padding:8px">Failed to load logs.</div>';
  }
}

// Auto-refresh every 30s
setTimeout(() => location.reload(), 30000);
</script>
</body>
</html>`;
}

module.exports = router;
