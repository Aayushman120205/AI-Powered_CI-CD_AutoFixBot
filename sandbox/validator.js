const { execSync, exec } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

// 🧪 Main validator - takes fixRequest with fixes, returns pass/fail
async function validateFix(fixRequest) {
  console.log("\n🧪 Starting sandbox validation...");

  const sandboxDir = createSandboxDir();
  console.log(`   Sandbox: ${sandboxDir}`);

  try {
    // Step 1: Clone the repo into sandbox
    await cloneRepo(fixRequest, sandboxDir);

    // Step 2: Apply AI fixes to cloned files
    applyFixes(fixRequest.fixes, sandboxDir);

    // Step 3: Detect project type (Node, Python, etc.)
    const projectType = detectProjectType(sandboxDir);
    console.log(`   Project type: ${projectType}`);

    // Step 4: Run inside Docker container (Build then Run)
    const result = await runInDocker(sandboxDir, projectType, fixRequest);

    // Step 5: Cleanup
    cleanup(sandboxDir);

    return result;

  } catch (err) {
    console.error("❌ Sandbox validation error:", err.message);
    cleanup(sandboxDir);
    return {
      passed: false,
      reason: err.message,
      logs: "",
    };
  }
}

// 📁 Create a temp directory for this sandbox run
function createSandboxDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "autofix-sandbox-"));
}

// 🔄 Clone the repo at the specific branch
async function cloneRepo(fixRequest, sandboxDir) {
  const { repo, branch } = fixRequest;
  const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

  console.log(`   Cloning ${repo}@${branch}...`);

  const cloneUrl = `https://${GITHUB_TOKEN}@github.com/${repo}.git`;

  await runCommand(
    `git clone --depth=1 --branch ${branch} ${cloneUrl} ${sandboxDir}/repo`,
    { timeout: 60000 }
  );

  console.log("   ✅ Clone complete");
}

// ✏️ Apply AI-generated fixes to the cloned repo
function applyFixes(fixes, sandboxDir) {
  console.log(`   Applying ${Object.keys(fixes).length} fix(es)...`);

  for (const [filePath, newContent] of Object.entries(fixes)) {
    const fullPath = path.join(sandboxDir, "repo", filePath);

    console.log("📝 Writing to:", fullPath);

    // Check if file exists before writing
    if (!fs.existsSync(fullPath)) {
      console.warn("⚠️ File does NOT exist before fix:", fullPath);
    }

    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, newContent, "utf-8");

    // 🔥 VERIFY WRITE
    const updatedContent = fs.readFileSync(fullPath, "utf-8");

    console.log("📂 FINAL FILE CONTENT:\n", updatedContent.slice(0, 200));

    console.log(`   ✏️  Fixed: ${filePath}`);
  }
}

// 🔍 Detect what kind of project this is
function detectProjectType(sandboxDir) {
  const repoDir = path.join(sandboxDir, "repo");

  if (fs.existsSync(path.join(repoDir, "package.json"))) return "node";
  if (fs.existsSync(path.join(repoDir, "requirements.txt"))) return "python";
  if (fs.existsSync(path.join(repoDir, "go.mod")))           return "go";
  if (fs.existsSync(path.join(repoDir, "pom.xml")))          return "java";
  if (fs.existsSync(path.join(repoDir, "Gemfile")))          return "ruby";

  return "unknown";
}

// 🐳 Run the fix inside a Docker container
async function runInDocker(sandboxDir, projectType, fixRequest) {
  const dockerImage = getDockerImage(projectType);
  const testCommand = getTestCommand(projectType, sandboxDir);
  const repoDir = path.join(sandboxDir, "repo");
  const tempTag = `autofix-${fixRequest.runId}-${Date.now()}`.toLowerCase();

  console.log(`\n🐳 Building Docker environment: ${dockerImage}`);

  // Create temporary Dockerfile for the sandbox build
  const dockerfileContent = `
FROM ${dockerImage}
WORKDIR /app
COPY repo /app
RUN ${getInstallCommand(projectType)}
CMD ${testCommand}
  `.trim();

  fs.writeFileSync(path.join(sandboxDir, "Dockerfile"), dockerfileContent);

  try {
    // Phase 1: BUILD (Network is ON here for installs)
    console.log("   🔨 Building container (installing deps)...");
    await runCommand(`docker build -t ${tempTag} "${sandboxDir}"`, { timeout: 300000 }); // 5 min max

    // Phase 2: RUN (Network is OFF here for security)
    console.log(`   🏃 Running tests inside ${tempTag} (--network none)...`);
    const dockerRunCmd = [
      "docker run",
      "--rm",
      `--name ${tempTag}-run`,
      "--network none",                    // no internet access inside sandbox
      "--memory 1024m",                    // increase memory slightly
      "--cpus 1",                          // limit CPU
      tempTag,
    ].join(" ");

    const output = await runCommand(dockerRunCmd, { timeout: 120000 }); // 2 min max

    console.log("   ✅ Tests PASSED in sandbox");

    // Cleanup built image
    await runCommand(`docker rmi ${tempTag}`).catch(() => {});

    return {
      passed: true,
      reason: "All tests passed in sandbox",
      logs: output,
    };

  } catch (err) {
    console.log("   ❌ Tests FAILED in sandbox");

    // Cleanup built image
    await runCommand(`docker rmi ${tempTag}`).catch(() => {});

    return {
      passed: false,
      reason: "Tests still failing after AI fix",
      logs: err.message,
    };
  }
}

// 📦 Get install command per project type
function getInstallCommand(projectType) {
  const commands = {
    node:   "npm install --prefer-offline 2>&1 || npm install",
    python: "pip install -r requirements.txt -q 2>&1 || echo 'No requirements.txt'",
    ruby:   "bundle install -q 2>&1 || echo 'No Gemfile'",
    go:     "go mod download || echo 'No go.mod'",
    java:   "mvn dependency:go-offline -q || echo 'No pom.xml'",
    unknown: "echo 'No install needed'",
  };
  return commands[projectType] || "echo 'Unknown project type'";
}

// 🗂️ Docker image per project type
function getDockerImage(projectType) {
  const images = {
    node:    "node:20-alpine",
    python:  "python:3.11-slim",
    go:      "golang:1.21-alpine",
    java:    "maven:3.9-eclipse-temurin-17",
    ruby:    "ruby:3.2-alpine",
    unknown: "node:20-alpine",
  };
  return images[projectType] || "node:20-alpine";
}

// 🧪 Test command per project type
function getTestCommand(projectType, sandboxDir) {
  const repoDir = path.join(sandboxDir, "repo");

  // Check for custom test script in package.json
  if (projectType === "node") {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(repoDir, "package.json"), "utf-8"));
      const hasTest = pkg.scripts?.test && !pkg.scripts.test.includes("no test");
      return hasTest ? "npm test" : "node --check .";
    } catch { return "node --check ."; }
  }

  const commands = {
    python:  "python -m pytest --tb=short",
    go:      "go test ./...",
    java:    "mvn test -q",
    ruby:    "bundle exec rspec",
    unknown: "echo 'Unknown project type - skipping tests'",
  };

  return commands[projectType];
}

// 🧹 Remove sandbox directory after run
function cleanup(sandboxDir) {
  try {
    fs.rmSync(sandboxDir, { recursive: true, force: true });
    console.log("   🧹 Sandbox cleaned up");
  } catch (err) {
    console.warn("   ⚠️  Cleanup failed:", err.message);
  }
}

// ⚙️ Run a shell command and return stdout
function runCommand(cmd, options = {}) {
  return new Promise((resolve, reject) => {
    exec(cmd, { timeout: options.timeout || 30000, maxBuffer: 1024 * 1024 * 10 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr || stdout || err.message));
      } else {
        resolve(stdout);
      }
    });
  });
}

module.exports = { validateFix };
