import {
  computeDeterministicBucket,
  EdgeBackpressureError,
  EdgeFlagEvalInput,
  EdgeFlagRule,
  evaluateEdgeFlag,
  evaluateEdgeFlagBatch,
  verifyEdgeDecisionSignature,
} from "back-end/src/services/growth2/r16F02EdgeFlagEngine";

const TEST_SECRET = "edge-flag-test-signing-secret-v1";

describe("r16F02EdgeFlagEngine", () => {
  it("computes deterministic SHA-256 buckets in [0, 1) across tenants, subjects, and salts", () => {
    const b1 = computeDeterministicBucket("tenant-a", "new-checkout", "user-1");
    const b2 = computeDeterministicBucket("tenant-a", "new-checkout", "user-1");
    const bOtherTenant = computeDeterministicBucket(
      "tenant-b",
      "new-checkout",
      "user-1",
    );
    const bOtherSubject = computeDeterministicBucket(
      "tenant-a",
      "new-checkout",
      "user-2",
    );
    const bSalted = computeDeterministicBucket(
      "tenant-a",
      "new-checkout",
      "user-1",
      "salt-2026",
    );

    expect(b1).toBe(b2);
    expect(b1).toBeGreaterThanOrEqual(0);
    expect(b1).toBeLessThan(1);
    expect(bOtherTenant).not.toBe(b1);
    expect(bOtherSubject).not.toBe(b1);
    expect(bSalted).not.toBe(b1);
  });

  it("matches targeting rules with eq and in operators", () => {
    const rules: EdgeFlagRule[] = [
      {
        id: "rule-eq",
        attribute: "tier",
        operator: "eq",
        value: "enterprise",
        returnValue: "vip-exp",
      },
      {
        id: "rule-in",
        attribute: "country",
        operator: "in",
        value: ["IN", "US", "DE"],
        returnValue: "regional-exp",
      },
    ];

    const eqRes = evaluateEdgeFlag(
      {
        tenantId: "t1",
        flagKey: "flag-targeting",
        subjectId: "u1",
        attributes: { tier: "enterprise", country: "FR" },
        rules,
        defaultValue: "control",
      },
      TEST_SECRET,
    );
    expect(eqRes.value).toBe("vip-exp");
    expect(eqRes.matchedRuleId).toBe("rule-eq");
    expect(eqRes.reason).toBe("rule_match");

    const inRes = evaluateEdgeFlag(
      {
        tenantId: "t1",
        flagKey: "flag-targeting",
        subjectId: "u2",
        attributes: { tier: "free", country: "IN" },
        rules,
        defaultValue: "control",
      },
      TEST_SECRET,
    );
    expect(inRes.value).toBe("regional-exp");
    expect(inRes.matchedRuleId).toBe("rule-in");
    expect(inRes.reason).toBe("rule_match");
  });

  it("matches targeting rules with contains, gt, and lt operators", () => {
    const rules: EdgeFlagRule[] = [
      {
        id: "rule-contains",
        attribute: "email",
        operator: "contains",
        value: "@beta.example",
        returnValue: true,
      },
      {
        id: "rule-gt",
        attribute: "spend",
        operator: "gt",
        value: 1000,
        returnValue: true,
      },
      {
        id: "rule-lt",
        attribute: "latencyBudget",
        operator: "lt",
        value: 5,
        returnValue: true,
      },
    ];

    const containsRes = evaluateEdgeFlag(
      {
        tenantId: "t1",
        flagKey: "ops-flag",
        subjectId: "u-email",
        attributes: { email: "qa@beta.example", spend: 100, latencyBudget: 10 },
        rules,
        defaultValue: false,
      },
      TEST_SECRET,
    );
    expect(containsRes.matchedRuleId).toBe("rule-contains");
    expect(containsRes.value).toBe(true);

    const gtRes = evaluateEdgeFlag(
      {
        tenantId: "t1",
        flagKey: "ops-flag",
        subjectId: "u-spend",
        attributes: {
          email: "user@other.example",
          spend: 1500,
          latencyBudget: 10,
        },
        rules,
        defaultValue: false,
      },
      TEST_SECRET,
    );
    expect(gtRes.matchedRuleId).toBe("rule-gt");
    expect(gtRes.value).toBe(true);

    const ltRes = evaluateEdgeFlag(
      {
        tenantId: "t1",
        flagKey: "ops-flag",
        subjectId: "u-lat",
        attributes: {
          email: "user@other.example",
          spend: 50,
          latencyBudget: 3,
        },
        rules,
        defaultValue: false,
      },
      TEST_SECRET,
    );
    expect(ltRes.matchedRuleId).toBe("rule-lt");
    expect(ltRes.value).toBe(true);
  });

  it("gates flag evaluation deterministically by rollout percentage", () => {
    const bucket = computeDeterministicBucket("t-rollout", "flag-r", "subj-42");
    const includedPct = Math.min(100, bucket * 100 + 1);
    const excludedPct = Math.max(0, bucket * 100 - 1);

    const included = evaluateEdgeFlag(
      {
        tenantId: "t-rollout",
        flagKey: "flag-r",
        subjectId: "subj-42",
        defaultValue: false,
        variationValue: true,
        rolloutPercentage: includedPct,
      },
      TEST_SECRET,
    );
    expect(included.value).toBe(true);
    expect(included.reason).toBe("rollout_match");

    const excluded = evaluateEdgeFlag(
      {
        tenantId: "t-rollout",
        flagKey: "flag-r",
        subjectId: "subj-42",
        defaultValue: false,
        variationValue: true,
        rolloutPercentage: excludedPct,
      },
      TEST_SECRET,
    );
    expect(excluded.value).toBe(false);
    expect(excluded.reason).toBe("rollout_excluded");
  });

  it("produces valid HMAC-SHA256 signatures and detects payload tampering", () => {
    const result = evaluateEdgeFlag(
      {
        tenantId: "t-sec",
        flagKey: "secure-flag",
        subjectId: "subj-99",
        defaultValue: "v1",
        variationValue: "v2",
        rolloutPercentage: 100,
      },
      TEST_SECRET,
    );

    expect(result.decisionSignature).toMatch(/^[0-9a-f]{64}$/);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyEdgeDecisionSignature(result, TEST_SECRET)).toBe(true);
    expect(verifyEdgeDecisionSignature(result, "wrong-secret")).toBe(false);

    const tampered = { ...result, value: "tampered-value" };
    expect(verifyEdgeDecisionSignature(tampered, TEST_SECRET)).toBe(false);
  });

  it("falls back deterministically to defaultValue when [SES-2] degradedMode is enabled", () => {
    const res = evaluateEdgeFlag(
      {
        tenantId: "t-deg",
        flagKey: "critical-flag",
        subjectId: "subj-1",
        attributes: { tier: "enterprise" },
        rules: [
          {
            id: "r1",
            attribute: "tier",
            operator: "eq",
            value: "enterprise",
            returnValue: "enabled",
          },
        ],
        defaultValue: "safe-default",
      },
      TEST_SECRET,
      true,
    );

    expect(res.value).toBe("safe-default");
    expect(res.fallbackApplied).toBe(true);
    expect(res.reason).toBe("degraded_deterministic_fallback");
    expect(res.matchedRuleId).toBeNull();
    expect(verifyEdgeDecisionSignature(res, TEST_SECRET)).toBe(true);
  });

  it("rejects batches exceeding adaptive worker backpressure limit with BACKPRESSURE_LIMIT_EXCEEDED", () => {
    const items: EdgeFlagEvalInput[] = Array.from({ length: 11 }, (_, i) => ({
      tenantId: "t-bp",
      flagKey: "bp-flag",
      subjectId: `u-${i}`,
      defaultValue: false,
    }));

    let thrown: unknown;
    try {
      evaluateEdgeFlagBatch(
        { items, backpressure: { maxBatchSize: 10 } },
        TEST_SECRET,
      );
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(EdgeBackpressureError);
    expect((thrown as { code?: string }).code).toBe(
      "BACKPRESSURE_LIMIT_EXCEEDED",
    );
  });

  it("throws when signing secret is empty", () => {
    expect(() =>
      evaluateEdgeFlag(
        {
          tenantId: "t-err",
          flagKey: "flag",
          subjectId: "u-1",
          defaultValue: false,
        },
        "",
      ),
    ).toThrow(/Signing secret is required/);
  });

  it("satisfies sub-5ms P95 SLA across 100 edge flag evaluations in a batch", () => {
    const items: EdgeFlagEvalInput[] = Array.from({ length: 100 }, (_, i) => ({
      tenantId: "t-perf",
      flagKey: "perf-flag",
      subjectId: `subject-${i}`,
      attributes: { score: i, region: i % 2 === 0 ? "IN" : "US" },
      rules: [
        {
          id: "r-score",
          attribute: "score",
          operator: "gt",
          value: 50,
          rolloutPercentage: 50,
          returnValue: "variant-b",
        },
      ],
      defaultValue: "variant-a",
    }));

    const batch = evaluateEdgeFlagBatch({ items }, TEST_SECRET, false);

    expect(batch.totalEvaluated).toBe(100);
    expect(batch.results).toHaveLength(100);
    expect(batch.degradedFallback).toBe(false);
    expect(batch.batchChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(batch.p95LatencyMs).toBeGreaterThanOrEqual(0);
    expect(batch.p95LatencyMs).toBeLessThan(5);
  });
});
