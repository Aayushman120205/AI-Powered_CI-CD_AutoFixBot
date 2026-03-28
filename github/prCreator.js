const https = require("https");

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

// 🚀 Main function - creates branch, commits fixes, opens PR
async function createPullRequest(fixRequest) {
  console.log("\n🚀 Creating Pull Request...");

  const { repoOwner, repoName, branch, commitSha, fixes, explanation, confidence } = fixRequest;

  try {
    // Step 1: Create a new branch for the fix
    const fixBranch = `autofix/${commitSha.slice(0, 7)}-${Date.now()}`;
    await createBranch({ repoOwner, repoName, fixBranch, commitSha });
    console.log(`   ✅ Branch created: ${fixBranch}`);

    // Step 2: Commit each fixed file to the new branch
    for (const [filePath, newContent] of Object.entries(fixes)) {
      await commitFile({ repoOwner, repoName, fixBranch, filePath, newContent, explanation });
      console.log(`   📝 Committed: ${filePath}`);
    }
    const existing = await checkExistingPR(repoOwner, repoName, commitSha);

    if (existing) {
      console.log("⚠️ PR already exists for this commit, skipping...");
      return existing;
    }
    // Step 3: Open the Pull Request
    const pr = await openPR({
      repoOwner,
      repoName,
      fixBranch,
      baseBranch: branch,
      explanation,
      confidence,
      fixRequest,
    });

    console.log(`\n✅ Pull Request opened!`);
    console.log(`   PR #${pr.number}: ${pr.title}`);
    console.log(`   URL: ${pr.html_url}`);

    return pr;

  } catch (err) {
    console.error("❌ PR creation failed:", err.message);
    return null;
  }
}

// 🌿 Create a new branch from the failing commit
async function createBranch({ repoOwner, repoName, fixBranch, commitSha }) {
  const body = {
    ref: `refs/heads/${fixBranch}`,
    sha: commitSha,
  };

  const res = await githubPost(
    `/repos/${repoOwner}/${repoName}/git/refs`,
    body
  );

  if (res.status !== 201) {
    throw new Error(`Failed to create branch: ${res.body}`);
  }
}

// 📝 Commit a single fixed file to the branch
async function commitFile({ repoOwner, repoName, fixBranch, filePath, newContent, explanation }) {
  // First get the current file's SHA (needed to update it)
  const currentFile = await githubGet(
    `/repos/${repoOwner}/${repoName}/contents/${filePath}?ref=${fixBranch}`
  );

  const fileData = JSON.parse(currentFile.body);
  const fileSha = fileData.sha;

  // Encode new content as base64
  const encoded = Buffer.from(newContent).toString("base64");

  const body = {
    message: `fix: auto-fix by AutoFix Bot\n\n${explanation.slice(0, 200)}`,
    content: encoded,
    sha: fileSha,
    branch: fixBranch,
  };

  const res = await githubPut(
    `/repos/${repoOwner}/${repoName}/contents/${filePath}`,
    body
  );

  if (res.status !== 200) {
    throw new Error(`Failed to commit ${filePath}: ${res.body}`);
  }
}

// 📬 Open the Pull Request
async function openPR({ repoOwner, repoName, fixBranch, baseBranch, explanation, confidence, fixRequest }) {
  const { runUrl, triggeredBy, workflowName, commitSha } = fixRequest;

  const filesChanged = Object.keys(fixRequest.fixes).map(f => `- \`${f}\``).join("\n");

  const confidenceBadge = {
    high:   "🟢 High",
    medium: "🟡 Medium",
    low:    "🔴 Low",
  }[confidence] || "🟡 Medium";

  const prBody = `## 🤖 AutoFix Bot — Automated Fix

### What happened
The workflow **${workflowName}** failed on commit \`${commitSha.slice(0, 7)}\` pushed by @${triggeredBy}.

### What was fixed
${explanation}

### Files changed
${filesChanged}

### Confidence
${confidenceBadge}

### Links
- [Failed workflow run](${runUrl})

---
> ⚠️ This PR was created automatically. Please review the changes before merging.
> Sandbox tests have already passed for this fix.`;

  const body = {
    title: `🤖 AutoFix: ${workflowName} failure on ${commitSha.slice(0, 7)}`,
    head: fixBranch,
    base: baseBranch,
    body: prBody,
    draft: confidence === "low", // open as draft if confidence is low
  };

  const res = await githubPost(
    `/repos/${repoOwner}/${repoName}/pulls`,
    body
  );

  if (res.status !== 201) {
    throw new Error(`Failed to open PR: ${res.body}`);
  }

  return JSON.parse(res.body);
}

// ── GitHub API helpers ────────────────────────────────────────

function githubGet(path) {
  return githubRequest("GET", path, null);
}

function githubPost(path, body) {
  return githubRequest("POST", path, body);
}

function githubPut(path, body) {
  return githubRequest("PUT", path, body);
}

function githubRequest(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;

    const options = {
      hostname: "api.github.com",
      path,
      method,
      headers: {
        "Authorization": `Bearer ${GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "AutoFix-Bot",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        ...(payload && { "Content-Length": Buffer.byteLength(payload) }),
      },
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });

    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}
async function checkExistingPR(repoOwner, repoName, commitSha) {
  const res = await githubGet(
    `/repos/${repoOwner}/${repoName}/pulls?state=open`
  );

  const prs = JSON.parse(res.body);

  if (!Array.isArray(prs)) return null;

  // Check if any PR is already for same commit
  const match = prs.find(pr =>
    pr.title.includes(commitSha.slice(0, 7))
  );

  return match || null;
}

module.exports = { createPullRequest };
