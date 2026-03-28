const { fetchWorkflowLogs }                                          = require("../utils/githubClient");
const { createAttempt, updateAttempt, addLog, classifyError } = require("../db/operations");

async function handleWorkflowFailed(payload) {
  const run = payload.workflow_run;
  const context = {
    repo:         payload.repository.full_name,
    branch:       run.head_branch,
    commitSha:    run.head_sha,
    workflowName: run.name,
    runId:        run.id,
    runUrl:       run.html_url,
    triggeredBy:  run.triggering_actor?.login,
    repoOwner:    payload.repository.owner.login,
    repoName:     payload.repository.name,
  };

  const startTime = Date.now();
  const attemptId = await createAttempt(context);
  const log = async (phase, msg, level = "info") => {
    console.log(`[${phase}] ${msg}`);
    await addLog(attemptId, phase, msg, level);
  };

  await log("webhook", `Failure on ${context.repo}@${context.branch} by ${context.triggeredBy}`);

  try {
    // Phase 1 — Fetch logs
    await updateAttempt(attemptId, { status: "analyzing" });
    await log("webhook", "Fetching error logs from GitHub...");
    const logs = await fetchWorkflowLogs(context);
    if (!logs) {
      await log("webhook", "Could not fetch logs", "error");
      await updateAttempt(attemptId, { status: "error", errorMsg: "Could not fetch logs" });
      return;
    }

    const errorType = classifyError(logs);
    await updateAttempt(attemptId, { errorType });
    await log("webhook", `Error classified as: ${errorType}`);

    const fixRequest = { ...context, errorLogs: logs, timestamp: new Date().toISOString() };

    // Phase 2 — AI
    await log("ai", "Sending to Claude AI for analysis...");
    const { analyzeAndFix } = require("../ai/analyzer");
    const result = await analyzeAndFix(fixRequest);
    if (!result) {
      await log("ai", "AI could not generate a fix", "error");
      await updateAttempt(attemptId, { status: "ai_failed", errorMsg: "AI returned no fix", durationMs: Date.now()-startTime });
      return;
    }

    const filesFixed = Object.keys(result.fixes);
    await log("ai", `Fix ready. Confidence: ${result.confidence}. Files: ${filesFixed.join(", ")}`);
    await updateAttempt(attemptId, {
      confidence:  result.confidence,
      explanation: result.explanation,
      filesFixed,
      tokensUsed:  result.tokensUsed || 0,
    });

    // Phase 3 — Sandbox
    await log("sandbox", "Validating fix in Docker sandbox...");
    const { validateFix } = require("../sandbox/validator");
    const validation = await validateFix(result);
    if (!validation.passed) {
      await log("sandbox", `Sandbox FAILED: ${validation.reason}`, "error");
      await updateAttempt(attemptId, { status: "sandbox_fail", errorMsg: validation.reason, durationMs: Date.now()-startTime });
      return;
    }
    await log("sandbox", "All tests passed in sandbox!");

    // Phase 4 — PR
    await log("pr", "Opening Pull Request...");
    const { createPullRequest } = require("../github/prCreator");
    const pr = await createPullRequest({ ...result, validationLogs: validation.logs });
    if (!pr) {
      await log("pr", "PR creation failed", "error");
      await updateAttempt(attemptId, { status: "error", errorMsg: "PR creation failed", durationMs: Date.now()-startTime });
      return;
    }

    await log("pr", `PR #${pr.number} opened: ${pr.html_url}`);
    await updateAttempt(attemptId, {
      status:    "pr_opened",
      prNumber:  pr.number,
      prUrl:     pr.html_url,
      durationMs: Date.now()-startTime,
    });

    console.log(`\n🎉 Done! PR #${pr.number} → ${pr.html_url}\n`);

  } catch(err) {
    console.error("❌ Error:", err.message);
    await updateAttempt(attemptId, { status: "error", errorMsg: err.message, durationMs: Date.now()-startTime });
  }
}

module.exports = { handleWorkflowFailed };
