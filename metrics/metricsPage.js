const express = require("express");
const router  = express.Router();
const { getMetrics } = require("../db/operations");

router.get("/", async (req, res) => {
  try {
    const m = await getMetrics();
    res.send(buildMetricsHTML(m));
  } catch (err) {
    console.error("Metrics error:", err);
    res.status(500).send("Internal Server Error");
  }
});

router.get("/api", async (req, res) => {
  try {
    const metrics = await getMetrics();
    res.json(metrics);
  } catch (err) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

function buildMetricsHTML(m) {
  // ── Trend chart bars ──────────────────────────────────────
  const maxVal = Math.max(...m.trend.map(d => d.total), 1);
  const trendBars = m.trend.map(d => {
    const hTotal = Math.round((d.total / maxVal) * 80);
    const hFixed = Math.round((d.fixed / maxVal) * 80);
    const day    = new Date(d.date).toLocaleDateString("en", { month:"short", day:"numeric" });
    return `
      <div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1;min-width:0">
        <div style="display:flex;flex-direction:column;justify-content:flex-end;height:80px;width:100%;align-items:center">
          <div style="width:80%;background:#312e81;border-radius:3px 3px 0 0;height:${hTotal}px;min-height:${d.total?2:0}px;position:relative">
            <div style="position:absolute;bottom:0;left:0;right:0;background:#10b981;border-radius:3px 3px 0 0;height:${hFixed}px;min-height:${d.fixed?2:0}px"></div>
          </div>
        </div>
        <span style="font-size:9px;color:#334155;white-space:nowrap">${day}</span>
      </div>`;
  }).join("");

  // ── Error type rows ───────────────────────────────────────
  const errorRows = m.byErrorType.map(e => {
    const pct   = e.total > 0 ? Math.round((e.fixed/e.total)*100) : 0;
    const color = pct >= 70 ? "#10b981" : pct >= 40 ? "#f59e0b" : "#ef4444";
    const label = e.error_type.replace(/_/g," ").replace(/\b\w/g, c => c.toUpperCase());
    return `
      <div style="padding:12px 0;border-bottom:1px solid #1e293b">
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;align-items:center">
          <span style="color:#cbd5e1;font-size:13px">${label}</span>
          <div style="display:flex;gap:12px;align-items:center">
            <span style="color:#475569;font-size:11px">${e.total} attempts</span>
            <span style="color:${color};font-weight:700;font-size:13px">${pct}%</span>
          </div>
        </div>
        <div style="background:#0a0f1e;border-radius:999px;height:5px;overflow:hidden">
          <div style="background:${color};height:100%;width:${pct}%;border-radius:999px;transition:width 1.2s ease"></div>
        </div>
      </div>`;
  }).join("");

  // ── Repo table rows ───────────────────────────────────────
  const repoRows = m.byRepo.map(r => {
    const pct  = r.total > 0 ? Math.round((r.fixed/r.total)*100) : 0;
    const color= pct>=70?"#10b981":pct>=40?"#f59e0b":"#ef4444";
    const avg  = r.avg_duration_ms ? Math.round(r.avg_duration_ms/1000)+"s" : "—";
    return `
      <tr style="border-bottom:1px solid #1e293b">
        <td style="padding:11px 14px;color:#cbd5e1;font-size:13px">${r.repo}</td>
        <td style="padding:11px 14px;color:#94a3b8;font-size:13px;text-align:center">${r.total}</td>
        <td style="padding:11px 14px;color:#10b981;font-size:13px;text-align:center">${r.fixed}</td>
        <td style="padding:11px 14px;text-align:center">
          <span style="color:${color};font-weight:700;font-size:13px">${pct}%</span>
        </td>
        <td style="padding:11px 14px;color:#475569;font-size:13px;text-align:center">${avg}</td>
      </tr>`;
  }).join("");

  // ── Confidence donut (CSS only) ───────────────────────────
  const confTotal = m.byConfidence.reduce((s,c) => s+c.count, 0) || 1;
  const confMap   = Object.fromEntries(m.byConfidence.map(c => [c.confidence, c.count]));
  const highPct   = Math.round(((confMap.high||0)/confTotal)*100);
  const medPct    = Math.round(((confMap.medium||0)/confTotal)*100);
  const lowPct    = Math.round(((confMap.low||0)/confTotal)*100);

  const confBars = [
    { label:"High",   count:confMap.high||0,   pct:highPct, color:"#10b981" },
    { label:"Medium", count:confMap.medium||0, pct:medPct,  color:"#f59e0b" },
    { label:"Low",    count:confMap.low||0,    pct:lowPct,  color:"#ef4444" },
  ].map(c => `
    <div style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span style="color:#94a3b8;font-size:12px">${c.label}</span>
        <span style="color:${c.color};font-size:12px;font-weight:700">${c.count} (${c.pct}%)</span>
      </div>
      <div style="background:#0a0f1e;border-radius:999px;height:6px;overflow:hidden">
        <div style="background:${c.color};height:100%;width:${c.pct}%;border-radius:999px;transition:width 1.2s ease"></div>
      </div>
    </div>`).join("");

  // ── Failure reasons ───────────────────────────────────────
  const failRows = m.failureReasons.map(f => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #1e293b">
      <span style="color:#94a3b8;font-size:12px">${f.error_msg}</span>
      <span style="background:#ef444415;color:#ef4444;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700">${f.count}x</span>
    </div>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>AutoFix Bot — Metrics</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:#0a0f1e;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
  .card{background:#111827;border:1px solid #1e293b;border-radius:14px;padding:20px}
  ::-webkit-scrollbar{width:4px}
  ::-webkit-scrollbar-thumb{background:#334155;border-radius:2px}
</style>
</head>
<body>

<!-- Navbar -->
<div style="background:#111827;border-bottom:1px solid #1e293b;padding:14px 28px;display:flex;align-items:center;justify-content:space-between">
  <div style="display:flex;align-items:center;gap:10px">
    <div style="background:linear-gradient(135deg,#6366f1,#8b5cf6);width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px">🤖</div>
    <div>
      <div style="font-weight:700;font-size:16px">AutoFix Bot</div>
      <div style="color:#475569;font-size:11px">Metrics & Analytics</div>
    </div>
  </div>
  <div style="display:flex;gap:10px">
    <a href="/dashboard" style="background:#1e293b;border:1px solid #334155;color:#94a3b8;padding:6px 14px;border-radius:7px;font-size:12px;text-decoration:none">← Dashboard</a>
    <a href="/metrics/api" target="_blank" style="background:#1e293b;border:1px solid #334155;color:#94a3b8;padding:6px 14px;border-radius:7px;font-size:12px;text-decoration:none">JSON API ↗</a>
  </div>
</div>

<div style="padding:24px 28px;max-width:1200px;margin:0 auto">

  <!-- Top KPI cards -->
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:20px">
    ${[
      { icon:"⚡", label:"Avg Fix Time",   value: m.avgDurationSec+"s",       color:"#818cf8" },
      { icon:"🎯", label:"Success Rate",   value: m.successRate+"%",           color: m.successRate>=60?"#10b981":"#f59e0b" },
      { icon:"🔤", label:"Tokens Used",    value: (m.totalTokens/1000).toFixed(1)+"k", color:"#f59e0b" },
      { icon:"💰", label:"Est. API Cost",  value: "$"+m.estimatedCost,         color:"#10b981" },
    ].map(s => `
      <div class="card" style="display:flex;align-items:center;gap:14px">
        <div style="font-size:28px">${s.icon}</div>
        <div>
          <div style="font-size:26px;font-weight:800;color:${s.color};line-height:1">${s.value}</div>
          <div style="color:#475569;font-size:12px;margin-top:3px">${s.label}</div>
        </div>
      </div>`).join("")}
  </div>

  <!-- Trend chart -->
  <div class="card" style="margin-bottom:16px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <div style="font-weight:700;font-size:15px">📈 14-Day Trend</div>
      <div style="display:flex;gap:16px">
        <span style="font-size:11px;color:#475569"><span style="display:inline-block;width:10px;height:10px;background:#312e81;border-radius:2px;margin-right:4px"></span>Total</span>
        <span style="font-size:11px;color:#475569"><span style="display:inline-block;width:10px;height:10px;background:#10b981;border-radius:2px;margin-right:4px"></span>Fixed</span>
      </div>
    </div>
    <div style="display:flex;align-items:flex-end;gap:3px;height:96px">${trendBars}</div>
  </div>

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">

    <!-- Error type breakdown -->
    <div class="card">
      <div style="font-weight:700;font-size:15px;margin-bottom:16px">🐛 Fix Rate by Error Type</div>
      ${errorRows || '<div style="color:#334155;font-size:13px">No data yet</div>'}
    </div>

    <!-- Confidence breakdown -->
    <div class="card">
      <div style="font-weight:700;font-size:15px;margin-bottom:16px">🎯 AI Confidence Distribution</div>
      ${confBars}
      <div style="margin-top:16px;padding:12px;background:#0a0f1e;border-radius:8px;font-size:12px;color:#475569;line-height:1.8">
        <strong style="color:#94a3b8">What this means:</strong><br>
        High → AI is confident, PR is ready to merge<br>
        Medium → Review recommended before merging<br>
        Low → Opens as Draft PR, needs human review
      </div>
    </div>

  </div>

  <!-- Repo table -->
  <div class="card" style="margin-bottom:16px;padding:0;overflow:hidden">
    <div style="padding:16px 18px;border-bottom:1px solid #1e293b;font-weight:700;font-size:15px">📁 Per Repository Breakdown</div>
    <table style="width:100%;border-collapse:collapse">
      <thead>
        <tr style="border-bottom:1px solid #1e293b">
          ${["REPOSITORY","TOTAL","FIXED","SUCCESS RATE","AVG FIX TIME"].map(h =>
            `<th style="padding:10px 14px;text-align:${h==="REPOSITORY"?"left":"center"};color:#334155;font-size:11px;font-weight:700">${h}</th>`
          ).join("")}
        </tr>
      </thead>
      <tbody>
        ${repoRows || `<tr><td colspan="5" style="padding:32px;text-align:center;color:#334155">No repo data yet</td></tr>`}
      </tbody>
    </table>
  </div>

  <!-- Failure reasons -->
  <div class="card">
    <div style="font-weight:700;font-size:15px;margin-bottom:12px">❌ Top Failure Reasons</div>
    ${failRows || '<div style="color:#334155;font-size:13px">No failures recorded — great job! 🎉</div>'}
  </div>

</div>
</body>
</html>`;
}

module.exports = router;
