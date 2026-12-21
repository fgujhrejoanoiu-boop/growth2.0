import { createHmac } from "node:crypto";
import {
  GitOpsSchemaSyncInput,
  reconcileGitOpsSchemaSync,
} from "../../src/services/growth2/r16F69GitOpsSchemaSyncEngine";

const TEST_SIGNING_SECRET = "test-gitops-signing-secret-r16-f69";

describe("r16F69GitOpsSchemaSyncEngine", () => {
  it("reports zero drift when desired resources match live resources", () => {
    const input: GitOpsSchemaSyncInput = {
      tenantId: "tenant-alpha",
      gitCommitSha: "abc123def456",
      desiredResources: [
        { key: "checkout_v2", kind: "flag", schemaHash: "hash-flag-1" },
        {
          key: "revenue_per_user",
          kind: "metric",
          schemaHash: "hash-metric-1",
        },
      ],
      liveResources: [
        { key: "checkout_v2", kind: "flag", schemaHash: "hash-flag-1" },
        {
          key: "revenue_per_user",
          kind: "metric",
          schemaHash: "hash-metric-1",
        },
      ],
    };

    const result = reconcileGitOpsSchemaSync(input, TEST_SIGNING_SECRET);

    expect(result.gitCommitSha).toBe("abc123def456");
    expect(result.addedKeys).toEqual([]);
    expect(result.driftedKeys).toEqual([]);
    expect(result.removedKeys).toEqual([]);
    expect(result.driftCount).toBe(0);
    expect(result.syncMode).toBe("gitops_declarative_apply");
    expect(result.degradedFallback).toBe(false);
  });

  it("detects added, drifted, and removed keys by kind and key", () => {
    const input: GitOpsSchemaSyncInput = {
      tenantId: "tenant-beta",
      gitCommitSha: "deadbeef0011",
      desiredResources: [
        { key: "shared_name", kind: "flag", schemaHash: "hash-v2" },
        { key: "new_metric", kind: "metric", schemaHash: "hash-new" },
        { key: "stable_flag", kind: "flag", schemaHash: "hash-same" },
      ],
      liveResources: [
        { key: "shared_name", kind: "flag", schemaHash: "hash-v1" },
        { key: "shared_name", kind: "metric", schemaHash: "hash-metric-old" },
        { key: "stable_flag", kind: "flag", schemaHash: "hash-same" },
      ],
    };

    const result = reconcileGitOpsSchemaSync(input, TEST_SIGNING_SECRET);

    expect(result.addedKeys).toEqual(["metric:new_metric"]);
    expect(result.driftedKeys).toEqual(["flag:shared_name"]);
    expect(result.removedKeys).toEqual(["metric:shared_name"]);
    expect(result.driftCount).toBe(3);
  });

  it("locks UI edits for all desired resource keys", () => {
    const input: GitOpsSchemaSyncInput = {
      tenantId: "tenant-gamma",
      gitCommitSha: "feedface9988",
      desiredResources: [
        { key: "pricing_banner", kind: "flag", schemaHash: "h1" },
        { key: "signup_conversion", kind: "metric", schemaHash: "h2" },
      ],
      liveResources: [],
    };

    const result = reconcileGitOpsSchemaSync(input, TEST_SIGNING_SECRET);

    expect(result.uiLockedKeys).toEqual([
      "pricing_banner",
      "signup_conversion",
    ]);
  });

  it("uses read_only_lock_fallback when degraded mode is enabled", () => {
    const input: GitOpsSchemaSyncInput = {
      tenantId: "tenant-delta",
      gitCommitSha: "112233445566",
      desiredResources: [
        { key: "search_ranker", kind: "flag", schemaHash: "h-search" },
      ],
      liveResources: [],
    };

    const result = reconcileGitOpsSchemaSync(input, TEST_SIGNING_SECRET, true);

    expect(result.syncMode).toBe("read_only_lock_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.uiLockedKeys).toEqual(["search_ranker"]);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 syncSignature", () => {
    const input: GitOpsSchemaSyncInput = {
      tenantId: "tenant-epsilon",
      gitCommitSha: "cafebabe7788",
      desiredResources: [
        { key: "onboarding_flow", kind: "flag", schemaHash: "h-onboard-1" },
      ],
      liveResources: [
        { key: "onboarding_flow", kind: "flag", schemaHash: "h-onboard-0" },
      ],
    };

    const result = reconcileGitOpsSchemaSync(input, TEST_SIGNING_SECRET);

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");
    expect(result.syncSignature).toBe(expectedSignature);

    const otherSecretResult = reconcileGitOpsSchemaSync(
      input,
      "different-signing-secret",
    );
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.syncSignature).not.toBe(result.syncSignature);
  });

  it("throws on empty gitCommitSha, empty desiredResources, or empty signingSecret", () => {
    expect(() =>
      reconcileGitOpsSchemaSync(
        {
          tenantId: "tenant-zeta",
          gitCommitSha: "   ",
          desiredResources: [{ key: "f1", kind: "flag", schemaHash: "h1" }],
          liveResources: [],
        },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid GitOps schema sync inputs");

    expect(() =>
      reconcileGitOpsSchemaSync(
        {
          tenantId: "tenant-zeta",
          gitCommitSha: "abc123",
          desiredResources: [],
          liveResources: [],
        },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid GitOps schema sync inputs");

    expect(() =>
      reconcileGitOpsSchemaSync(
        {
          tenantId: "tenant-zeta",
          gitCommitSha: "abc123",
          desiredResources: [{ key: "f1", kind: "flag", schemaHash: "h1" }],
          liveResources: [],
        },
        "",
      ),
    ).toThrow("Invalid GitOps schema sync inputs");
  });
});
