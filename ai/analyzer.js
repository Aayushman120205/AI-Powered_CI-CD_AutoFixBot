const { GoogleGenerativeAI } = require("@google/generative-ai");

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const { fetchFileContent, fetchChangedFiles } = require("../utils/githubClient");

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

// 🧠 Main AI analysis function - called from workflowHandler
async function analyzeAndFix(fixRequest) {
  console.log("\n🤖 Starting AI analysis...");

  try {
    // Step 1: Get the files that were changed in this commit
    const changedFiles = await fetchChangedFiles(fixRequest);
    if (!changedFiles || changedFiles.length === 0) {
      console.warn("⚠️  No changed files found");
      return null;
    }

    console.log(`   Found ${changedFiles.length} changed file(s):`);
    changedFiles.forEach(f => console.log(`   - ${f}`));

    // Step 2: Fetch content of each changed file
    const fileContents = {};
    for (const filePath of changedFiles.slice(0, 5)) { // max 5 files to control token usage
      const content = await fetchFileContent(fixRequest, filePath);
      if (content) fileContents[filePath] = content;
    }

    // Step 3: Build prompt and call Gemini
    const aiResponse = await callGeminiForFix({
      errorLogs: fixRequest.errorLogs,
      fileContents,
      repo: fixRequest.repo,
      branch: fixRequest.branch,
      commitSha: fixRequest.commitSha,
    });

    if (!aiResponse) {
      console.error("❌ AI returned no response");
      return null;
    }

    console.log("\n✅ AI fix generated successfully");
    console.log(`   Files to fix: ${Object.keys(aiResponse.fixes).length}`);
    console.log(`   Explanation: ${aiResponse.explanation.slice(0, 100)}...`);

    return {
      ...fixRequest,
      fixes: aiResponse.fixes,           // { "path/file.js": "corrected content" }
      explanation: aiResponse.explanation, // human-readable summary
      confidence: aiResponse.confidence,   // high / medium / low
    };

  } catch (err) {
    console.error("❌ AI analysis failed:", err.message);
    return null;
  }
}


// 📡 Call Gemini API with error context + broken code
async function callGeminiForFix({ errorLogs, fileContents, repo, branch, commitSha }) {
  const filesBlock = Object.entries(fileContents)
    .map(([path, content]) => `### FILE: ${path}\n\`\`\`\n${content}\n\`\`\``)
    .join("\n\n");

  const prompt = `You are an expert software engineer and debugger.

    A GitHub Actions CI/CD pipeline failed.

## ERROR LOGS:
${errorLogs}

## CHANGED FILES:
${filesBlock}

## IMPORTANT INSTRUCTIONS:
- Identify the EXACT failing test and error.
- DO NOT guess.
- DO NOT fix unrelated functions.
- Focus ONLY on the failing test.
- If error shows Expected vs Received → fix formatting/output.
- If error mentions specific function → fix that function ONLY.

## OUTPUT FORMAT:
Return ONLY valid JSON:
{
  "explanation": "what exactly failed and why",
  "confidence": "high | medium | low",
  "fixes": {
    "file.js": "full corrected code"
  }
}`;

console.log("\n📤 ========= INPUT TO AI =========\n");
console.log("ERROR LOGS:\n", errorLogs.slice(0, 1000));
console.log("\nFILES:\n", Object.keys(fileContents));
console.log("\nPROMPT PREVIEW:\n", prompt.slice(0, 1000));
console.log("\n=================================\n");

  const model = genAI.getGenerativeModel({ model:"gemini-2.5-flash" });
  const result = await model.generateContent(prompt);
  const rawText = result.response.text();
  
  try {
  const cleaned = rawText
    .replace(/```json/g, "")
    .replace(/```/g, "")
    .trim();

  // Extract only JSON part safely
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  console.log("\n🤖 ========= RAW AI RESPONSE =========\n");
  console.log(rawText);
  console.log("\n=====================================\n");
  if (start === -1 || end === -1) {
    throw new Error("No JSON found in response");
  }

  const jsonString = cleaned.slice(start, end + 1);
  const parsed = JSON.parse(jsonString);

  console.log("\n🧠 ========= PARSED AI FIX =========\n");
  console.log(JSON.stringify(parsed, null, 2));
  console.log("\n===================================\n");

  return parsed;

} catch (e) {
  console.error("❌ Gemini JSON parse error:");
  console.error("RAW RESPONSE:", rawText.slice(0, 300));
  return null;
}

}

module.exports = { analyzeAndFix };
