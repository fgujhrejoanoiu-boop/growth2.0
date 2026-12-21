#!/usr/bin/env node
import fs from "node:fs";
import process from "node:process";

const MASTER_TRACKER_IDS = new Set(["2", "3"]);

export function parseArgs(argv) {
  const args = { prBody: null, diff: null, testReport: null };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--pr-body" && i + 1 < argv.length) {
      args.prBody = argv[++i];
    } else if (token === "--diff" && i + 1 < argv.length) {
      args.diff = argv[++i];
    } else if (token === "--test-report" && i + 1 < argv.length) {
      args.testReport = argv[++i];
    }
  }
  return args;
}

export function validatePrBody(bodyText) {
  const errors = [];
  if (!bodyText || bodyText.trim().length === 0) {
    errors.push("PR body is empty.");
    return errors;
  }

  const requiredSections = [
    "## Summary",
    "## Acceptance Evidence",
    "## Before-Fix / Negative-Case Proof",
    "## Exact Verification Commands & Results",
    "## Checklist",
  ];
  for (const sec of requiredSections) {
    if (!bodyText.includes(sec)) {
      errors.push(`Missing required PR template section: ${sec}`);
    }
  }

  // Reject auto-close keywords on master tracking issues (#2, #3)
  const autoCloseRegex =
    /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi;
  for (const match of bodyText.matchAll(autoCloseRegex)) {
    if (MASTER_TRACKER_IDS.has(match[1])) {
      errors.push(
        `Forbidden auto-close keyword '${match[0]}' on master tracker #${match[1]}; use 'Part of #${match[1]}'.`,
      );
    }
  }

  // Reject unchecked checklist items
  if (/^\s*-\s*\[\s\]\s+/m.test(bodyText)) {
    errors.push(
      "PR checklist contains unchecked items (- [ ]); complete all items or keep PR in Draft.",
    );
  }

  // Ensure negative-case proof has concrete content
  const negMatch = bodyText.match(
    /## Before-Fix \/ Negative-Case Proof([\s\S]*?)(?:\n## |$)/,
  );
  if (!negMatch || negMatch[1].trim().length < 25) {
    errors.push(
      "Before-Fix / Negative-Case Proof section is missing concrete evidence.",
    );
  }

  return errors;
}

export function validateDiff(diffText) {
  const errors = [];
  if (!diffText) {
    return errors;
  }

  let currentFile = "";
  const lines = diffText.split(/\r?\n/);

  for (const line of lines) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith("+") || line.startsWith("+++")) {
      continue;
    }

    const added = line.slice(1);
    const isTestOrPolicyFile =
      currentFile.includes("verify-pr-evidence") ||
      currentFile.startsWith("docs/engineering/") ||
      currentFile.startsWith("ci/");

    if (isTestOrPolicyFile) {
      continue;
    }

    // 1. Hidden test bypasses
    if (/\b(?:it|test|describe)\.(?:skip|only)\s*\(/.test(added)) {
      errors.push(
        `Forbidden skipped/focused test in ${currentFile}: ${added.trim()}`,
      );
    }

    // 2. continue-on-error: true in required workflows
    if (
      currentFile.startsWith(".github/workflows/") &&
      /continue-on-error\s*:\s*true/i.test(added)
    ) {
      errors.push(
        `Forbidden 'continue-on-error: true' in workflow ${currentFile}.`,
      );
    }

    // 3. Unresolved TODO/FIXME in added source code
    if (
      /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(currentFile) &&
      !currentFile.includes(".test.") &&
      /\b(?:TODO|FIXME)\b/.test(added)
    ) {
      errors.push(
        `Unresolved TODO/FIXME in added source line (${currentFile}): ${added.trim()}`,
      );
    }

    // 4. Spoofable raw identity/role headers in API handlers
    const isApiSource =
      currentFile.includes("/api/") &&
      !currentFile.includes(".test.") &&
      !currentFile.endsWith("growth2AuthGuard.ts");
    if (
      isApiSource &&
      /headers\s*\[?\s*["'`](?:x-actor-roles|x-actor-permissions|x-actor-id|x-tenant-id)["'`]/i.test(
        added,
      )
    ) {
      errors.push(
        `Forbidden spoofable identity/role header read in API handler (${currentFile}): ${added.trim()}`,
      );
    }

    // 5. Non-cryptographic placeholder hashes in source files
    if (
      /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(currentFile) &&
      !currentFile.includes(".test.") &&
      /(?:fnv1a|2166136261|16777619|createHash\s*\(\s*["'`]md5["'`]\s*\))/i.test(
        added,
      )
    ) {
      errors.push(
        `Forbidden non-cryptographic placeholder hash in ${currentFile}: ${added.trim()}`,
      );
    }
  }

  return errors;
}

export function validateTestReport(reportJson) {
  const errors = [];
  if (!reportJson || typeof reportJson !== "object") {
    errors.push("Test report is missing or invalid JSON.");
    return errors;
  }

  // Support Jest JSON format (--json) and generic { total, passed, failed, skipped }
  const total =
    typeof reportJson.numTotalTests === "number"
      ? reportJson.numTotalTests
      : typeof reportJson.total === "number"
        ? reportJson.total
        : 0;
  const failed =
    typeof reportJson.numFailedTests === "number"
      ? reportJson.numFailedTests
      : typeof reportJson.failed === "number"
        ? reportJson.failed
        : -1;
  const skipped =
    typeof reportJson.numPendingTests === "number"
      ? reportJson.numPendingTests + (reportJson.numTodoTests || 0)
      : typeof reportJson.skipped === "number"
        ? reportJson.skipped
        : 0;

  if (total <= 0) {
    errors.push(`Test report has 0 executed tests (numTotalTests=${total}).`);
  }
  if (failed !== 0) {
    errors.push(`Test report contains failing tests (failed=${failed}).`);
  }
  if (skipped > 0) {
    errors.push(
      `Test report contains skipped/pending tests (skipped=${skipped}).`,
    );
  }
  if (reportJson.success === false) {
    errors.push("Test report indicates success=false.");
  }

  return errors;
}

export function runValidation(args) {
  const errors = [];
  if (!args.prBody && !args.diff && !args.testReport) {
    errors.push(
      "At least one of --pr-body, --diff, or --test-report must be provided.",
    );
    return errors;
  }

  if (args.prBody) {
    if (!fs.existsSync(args.prBody)) {
      errors.push(`PR body file not found: ${args.prBody}`);
    } else {
      errors.push(...validatePrBody(fs.readFileSync(args.prBody, "utf8")));
    }
  }

  if (args.diff) {
    if (!fs.existsSync(args.diff)) {
      errors.push(`Diff file not found: ${args.diff}`);
    } else {
      errors.push(...validateDiff(fs.readFileSync(args.diff, "utf8")));
    }
  }

  if (args.testReport) {
    if (!fs.existsSync(args.testReport)) {
      errors.push(`Test report file not found: ${args.testReport}`);
    } else {
      try {
        const parsed = JSON.parse(fs.readFileSync(args.testReport, "utf8"));
        errors.push(...validateTestReport(parsed));
      } catch (err) {
        errors.push(
          `Failed to parse JSON test report: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  return errors;
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("verify-pr-evidence.mjs")
) {
  const args = parseArgs(process.argv.slice(2));
  const errors = runValidation(args);
  if (errors.length > 0) {
    process.stderr.write("PR_EVIDENCE_FAILED:\n");
    for (const err of errors) {
      process.stderr.write(`  - ${err}\n`);
    }
    process.exit(1);
  }
  process.stdout.write("PR_EVIDENCE_PASSED\n");
}
