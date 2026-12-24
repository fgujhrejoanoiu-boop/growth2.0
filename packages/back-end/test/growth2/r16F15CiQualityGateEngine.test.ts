import { createHmac } from "node:crypto";
import {
  CiQualitySnapshotInput,
  evaluateCiQualitySnapshot,
} from "../../src/services/growth2/r16F15CiQualityGateEngine";

const TEST_SIGNING_SECRET = "test-ci-quality-gate-secret-key";

function buildBaseInput(
  overrides: Partial<CiQualitySnapshotInput> = {},
): CiQualitySnapshotInput {
  return {
    tenantId: "tenant-growth2",
    pipelineKey: "r16-f15-ci-suite",
    baselineEndpoints: [
      {
        method: "GET",
        path: "/api/v1/experiments",
        requiredFields: ["id", "name"],
      },
      {
        method: "POST",
        path: "/api/v1/experiments",
        requiredFields: ["name", "metricId"],
      },
    ],
    candidateEndpoints: [
      {
        method: "GET",
        path: "/api/v1/experiments",
        requiredFields: ["id", "name"],
      },
      {
        method: "POST",
        path: "/api/v1/experiments",
        requiredFields: ["name", "metricId"],
      },
    ],
    idorProbes: [
      {
        probeId: "probe-cross-tenant-read",
        expectedStatus: 403,
        actualStatus: 403,
      },
      {
        probeId: "probe-cross-tenant-write",
        expectedStatus: 404,
        actualStatus: 404,
      },
    ],
    baselineP95Ms: 100,
    candidateP95Ms: 110,
    errorRatePct: 0.2,
    ...overrides,
  };
}

describe("r16F15CiQualityGateEngine", () => {
  it("passes cleanly when there is no drift, all IDOR probes pass, and latency/error are within budget", () => {
    const result = evaluateCiQualitySnapshot(
      buildBaseInput(),
      TEST_SIGNING_SECRET,
    );

    expect(result.verdict).toBe("pass");
    expect(result.breakingDrifts).toEqual([]);
    expect(result.failedIdorProbes).toEqual([]);
    expect(result.blockingReasons).toEqual([]);
    expect(result.p95RegressionPct).toBeCloseTo(10, 5);
    expect(result.maxP95RegressionPct).toBe(15);
    expect(result.maxErrorRatePct).toBe(0.5);
    expect(result.degraded).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.snapshotSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("fails when a baseline endpoint is missing in the candidate", () => {
    const input = buildBaseInput({
      candidateEndpoints: [
        {
          method: "GET",
          path: "/api/v1/experiments",
          requiredFields: ["id", "name"],
        },
      ],
    });

    const result = evaluateCiQualitySnapshot(input, TEST_SIGNING_SECRET);

    expect(result.verdict).toBe("fail");
    expect(result.breakingDrifts).toEqual([
      "Missing endpoint in candidate: POST /api/v1/experiments",
    ]);
    expect(result.blockingReasons).toContain(
      "Contract drift: Missing endpoint in candidate: POST /api/v1/experiments",
    );
  });

  it("fails when a new required field is added to an existing endpoint", () => {
    const input = buildBaseInput({
      candidateEndpoints: [
        {
          method: "GET",
          path: "/api/v1/experiments",
          requiredFields: ["id", "name"],
        },
        {
          method: "POST",
          path: "/api/v1/experiments",
          requiredFields: ["name", "metricId", "ownerEmail"],
        },
      ],
    });

    const result = evaluateCiQualitySnapshot(input, TEST_SIGNING_SECRET);

    expect(result.verdict).toBe("fail");
    expect(result.breakingDrifts).toEqual([
      "New required field added on POST /api/v1/experiments: ownerEmail",
    ]);
    expect(result.blockingReasons).toContain(
      "Contract drift: New required field added on POST /api/v1/experiments: ownerEmail",
    );
  });

  it("fails when an IDOR probe status mismatches expected status", () => {
    const input = buildBaseInput({
      idorProbes: [
        {
          probeId: "probe-cross-tenant-read",
          expectedStatus: 403,
          actualStatus: 200,
        },
        {
          probeId: "probe-cross-tenant-write",
          expectedStatus: 404,
          actualStatus: 404,
        },
      ],
    });

    const result = evaluateCiQualitySnapshot(input, TEST_SIGNING_SECRET);

    expect(result.verdict).toBe("fail");
    expect(result.failedIdorProbes).toEqual([
      "probe-cross-tenant-read (expected 403, got 200)",
    ]);
    expect(result.blockingReasons).toContain(
      "IDOR probe failed: probe-cross-tenant-read (expected 403, got 200)",
    );
  });

  it("fails when P95 latency regression exceeds the budget", () => {
    const input = buildBaseInput({
      baselineP95Ms: 100,
      candidateP95Ms: 120,
      maxP95RegressionPct: 15,
    });

    const result = evaluateCiQualitySnapshot(input, TEST_SIGNING_SECRET);

    expect(result.verdict).toBe("fail");
    expect(result.p95RegressionPct).toBeCloseTo(20, 5);
    expect(result.blockingReasons).toContain(
      "P95 latency regression 20.00% exceeds limit 15%",
    );
  });

  it("fails when error rate exceeds the budget", () => {
    const input = buildBaseInput({
      errorRatePct: 0.8,
      maxErrorRatePct: 0.5,
    });

    const result = evaluateCiQualitySnapshot(input, TEST_SIGNING_SECRET);

    expect(result.verdict).toBe("fail");
    expect(result.blockingReasons).toContain(
      "Error rate 0.8% exceeds limit 0.5%",
    );
  });

  it("returns degraded_hold when degraded mode is enabled and there are no blocking reasons", () => {
    const result = evaluateCiQualitySnapshot(
      buildBaseInput(),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.verdict).toBe("degraded_hold");
    expect(result.degraded).toBe(true);
    expect(result.blockingReasons).toEqual([]);
  });

  it("returns fail even in degraded mode when blocking reasons exist", () => {
    const result = evaluateCiQualitySnapshot(
      buildBaseInput({ errorRatePct: 1.5 }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.verdict).toBe("fail");
    expect(result.degraded).toBe(true);
    expect(result.blockingReasons.length).toBeGreaterThan(0);
  });

  it("produces a valid HMAC-SHA256 signature verifiable with the same signingSecret", () => {
    const result = evaluateCiQualitySnapshot(
      buildBaseInput(),
      TEST_SIGNING_SECRET,
    );

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.snapshotSignature).toBe(expectedSignature);

    const wrongSecretSignature = createHmac("sha256", "wrong-secret")
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.snapshotSignature).not.toBe(wrongSecretSignature);
  });

  it("handles zero baselineP95Ms without division by zero", () => {
    const result = evaluateCiQualitySnapshot(
      buildBaseInput({ baselineP95Ms: 0, candidateP95Ms: 50 }),
      TEST_SIGNING_SECRET,
    );

    expect(result.p95RegressionPct).toBe(0);
    expect(result.verdict).toBe("pass");
  });

  it("throws when signingSecret is empty", () => {
    expect(() => evaluateCiQualitySnapshot(buildBaseInput(), "   ")).toThrow(
      "signingSecret must be a non-empty string",
    );
  });
});
