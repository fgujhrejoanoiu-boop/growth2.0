import test from "node:test";
import assert from "node:assert/strict";
import {
  validatePrBody,
  validateDiff,
  validateTestReport,
} from "./verify-pr-evidence.mjs";

const VALID_PR_BODY = `
## Summary

Part of #2 (R16-F01, R16-F02, R16-F03, R16-F04, R16-F05)

## Acceptance Evidence

| Requirement | Persistence | Auth | UI | Result |
| :--- | :--- | :--- | :--- | :--- |
| R16-F01 | Mongoose + SQL | growth2AuthGuard | pages/growth2/batch-1.tsx | PASS |

## Before-Fix / Negative-Case Proof

Spoofed x-actor-roles and x-tenant-id headers without valid API key or signed session return 401 UNAUTHENTICATED with Cache-Control: no-store. Cross-tenant requests return 403 TENANT_MISMATCH.

## Exact Verification Commands & Results

\`\`\`bash
pnpm --filter back-end exec jest --json
\`\`\`

## Checklist

- [x] Exact 100% 4-layer implementation complete.
- [x] Zero volatile in-memory Map adapters in production routes.
`;

test("accepts valid PR body with Part of #2 and checked items", () => {
  const errs = validatePrBody(VALID_PR_BODY);
  assert.deepEqual(errs, []);
});

test("rejects Closes #2 and Fixes #3 on master trackers", () => {
  const errs = validatePrBody(
    VALID_PR_BODY.replace("Part of #2", "Closes #2 and Fixes #3"),
  );
  assert.ok(errs.some((e) => e.includes("Closes #2")));
  assert.ok(errs.some((e) => e.includes("Fixes #3")));
});

test("rejects unchecked checklist items and missing sections", () => {
  const errs = validatePrBody("## Summary\n- [ ] Unchecked item\n");
  assert.ok(
    errs.some((e) => e.includes("Missing required PR template section")),
  );
  assert.ok(errs.some((e) => e.includes("unchecked items")));
});

test("rejects spoofable headers, FNV-1a/MD5 hashes, skipped tests, and continue-on-error in diffs", () => {
  const badDiff = [
    "+++ b/packages/back-end/src/api/sample/sample.router.ts",
    '+const roles = req.headers["x-actor-roles"];',
    '+const hash = crypto.createHash("md5").update(x).digest("hex");',
    "+// TODO: wire real db later",
    "+++ b/packages/back-end/test/sample.test.ts",
    '+it.skip("broken test", () => {});',
    "+++ b/.github/workflows/ci.yml",
    "+    continue-on-error: true",
  ].join("\n");

  const errs = validateDiff(badDiff);
  assert.ok(errs.some((e) => e.includes("spoofable identity/role header")));
  assert.ok(errs.some((e) => e.includes("placeholder hash")));
  assert.ok(errs.some((e) => e.includes("TODO/FIXME")));
  assert.ok(errs.some((e) => e.includes("skipped/focused test")));
  assert.ok(errs.some((e) => e.includes("continue-on-error: true")));
});

test("accepts clean diff with real SHA-256 and growth2AuthGuard", () => {
  const cleanDiff = [
    "+++ b/packages/back-end/src/api/sample/sample.router.ts",
    '+const digest = crypto.createHash("sha256").update(payload).digest("hex");',
    "+const principal = await authenticateGrowth2Request(req);",
  ].join("\n");
  assert.deepEqual(validateDiff(cleanDiff), []);
});

test("validates Jest JSON test reports fail-closed", () => {
  assert.deepEqual(
    validateTestReport({
      success: true,
      numTotalTests: 42,
      numPassedTests: 42,
      numFailedTests: 0,
      numPendingTests: 0,
    }),
    [],
  );

  const emptyErrs = validateTestReport({
    success: true,
    numTotalTests: 0,
    numFailedTests: 0,
    numPendingTests: 0,
  });
  assert.ok(emptyErrs.some((e) => e.includes("0 executed tests")));

  const failErrs = validateTestReport({
    success: false,
    numTotalTests: 10,
    numFailedTests: 1,
    numPendingTests: 2,
  });
  assert.ok(failErrs.some((e) => e.includes("failing tests")));
  assert.ok(failErrs.some((e) => e.includes("skipped/pending tests")));
});
