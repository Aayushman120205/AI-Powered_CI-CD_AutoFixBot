const https = require("https");

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

// 📡 Make a GitHub API request
function githubRequest(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "api.github.com",
      path,
      method: "GET",
      headers: {
        "Authorization": `Bearer ${GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "AutoFix-Bot",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: data, headers: res.headers }); }
        catch (e) { reject(e); }
      });
    });

    req.on("error", reject);
    req.end();
  });
}

// 📥 Fetch logs for a failed workflow run
async function fetchWorkflowLogs(context) {
  try {
    const { repoOwner, repoName, runId } = context;

    // Step 1: Get list of jobs in the run
    const jobsRes = await githubRequest(
      `/repos/${repoOwner}/${repoName}/actions/runs/${runId}/jobs`
    );
    const jobs = JSON.parse(jobsRes.body);

    if (!jobs.jobs || jobs.jobs.length === 0) {
      console.warn("⚠️  No jobs found for this run");
      return null;
    }

    // Step 2: Find failed jobs only
    const failedJobs = jobs.jobs.filter(j => j.conclusion === "failure");
    console.log(`   Found ${failedJobs.length} failed job(s)`);

    // Step 3: Extract failed steps from each job
    let errorSummary = "";
    for (const job of failedJobs) {
      if (job.name !== "test") continue;
      errorSummary += `\n=== FAILED JOB: ${job.name} ===\n`;

      const failedSteps = job.steps?.filter(s => s.conclusion === "failure") || [];
      for (const step of failedSteps) {
        errorSummary += `  Step: ${step.name}\n`;
        errorSummary += `  Status: ${step.conclusion}\n`;
      }
    }

    // Step 4: Download full log file
    const logsRes = await githubRequest(
      `/repos/${repoOwner}/${repoName}/actions/runs/${runId}/logs`
    );

    // GitHub returns a redirect (302) to the zip file
    const axios = require("axios");
const AdmZip = require("adm-zip");

if (logsRes.status === 302) {
  const zipUrl = logsRes.headers.location;
  console.log("   Logs available at:", zipUrl);

  // 🔥 DOWNLOAD ZIP
  const response = await axios.get(zipUrl, {
    responseType: "arraybuffer"
  });

  const zip = new AdmZip(response.data);
  const entries = zip.getEntries();

  let fullLogs = "";

  entries.forEach(entry => {
    fullLogs += entry.getData().toString("utf8") + "\n";
  });

  // 🔥 EXTRACT ONLY IMPORTANT LINES
  const usefulLogs = fullLogs
    .split("\n")
    .filter(line =>
      line.includes("FAIL") ||
      line.includes("✕") ||
      line.includes("Expected:") ||
      line.includes("Received:")
    )
    .join("\n");

  errorSummary += `\n\n=== ACTUAL TEST FAILURE ===\n${usefulLogs}`;
}

    return errorSummary || "No error details extracted";

  } catch (err) {
    console.error("❌ Error fetching logs:", err.message);
    return null;
  }
}

// 📂 Get list of files changed in the failing commit
async function fetchChangedFiles(context) {
  try {
    const { repoOwner, repoName, commitSha } = context;

    const res = await githubRequest(
      `/repos/${repoOwner}/${repoName}/commits/${commitSha}`
    );
    const data = JSON.parse(res.body);
    if (!data.files) return [];

    // Only return code files, skip deleted/lock files/images
    const codeExtensions = [".js", ".ts", ".jsx", ".tsx", ".py", ".go", ".java", ".rb", ".php", ".cs", ".json", ".yaml", ".yml"];
    return data.files
      .filter(f => codeExtensions.some(ext => f.filename.endsWith(ext)))
      .filter(f => f.status !== "removed")
      .map(f => f.filename);

  } catch (err) {
    console.error("❌ Error fetching changed files:", err.message);
    return [];
  }
}

// 📄 Fetch the current content of a specific file from the repo
async function fetchFileContent(context, filePath) {
  try {
    const { repoOwner, repoName, branch } = context;

    const res = await githubRequest(
      `/repos/${repoOwner}/${repoName}/contents/${filePath}?ref=${branch}`
    );
    const data = JSON.parse(res.body);
    if (!data.content) return null;

    // GitHub returns base64 encoded content
    return Buffer.from(data.content, "base64").toString("utf-8");
  } catch (err) {
    console.error(`❌ Error fetching file ${filePath}:`, err.message);
    return null;
  }
}

module.exports = { fetchWorkflowLogs, fetchChangedFiles, fetchFileContent };
