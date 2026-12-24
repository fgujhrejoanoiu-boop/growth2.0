import { createHash, createHmac } from "node:crypto";
import {
  computeJoinFreeFederatedRollup,
  FederatedMetricBridgeInput,
} from "../../src/services/growth2/r16F44FederatedMetricBridgeEngine";

describe("r16F44FederatedMetricBridgeEngine", () => {
  const testSecret = "test-ephemeral-signing-secret-r16f44";

  const baseInput: FederatedMetricBridgeInput = {
    tenantId: "tenant_acme_01",
    exposureWarehouse: "clickhouse",
    outcomeWarehouse: "snowflake",
    arrowTlsEnabled: true,
    cohorts: [
      { cohortKey: "exp_a:control", exposures: 1000, outcomeTotal: 125 },
      { cohortKey: "exp_a:variant", exposures: 2000, outcomeTotal: 340 },
    ],
  };

  it("computes a valid join-free rollup across ClickHouse and Snowflake with deterministic bucketHash and < 5000ms SLA", () => {
    const result = computeJoinFreeFederatedRollup(baseInput, testSecret);
    const repeat = computeJoinFreeFederatedRollup(baseInput, testSecret);

    expect(result.tenantId).toBe("tenant_acme_01");
    expect(result.exposureWarehouse).toBe("clickhouse");
    expect(result.outcomeWarehouse).toBe("snowflake");
    expect(result.bridgeMode).toBe("arrow_flight_join_free");
    expect(result.degradedFallback).toBe(false);

    const expectedHash0 = createHash("sha256")
      .update("tenant_acme_01:exp_a:control", "utf8")
      .digest("hex")
      .slice(0, 16);
    const expectedHash1 = createHash("sha256")
      .update("tenant_acme_01:exp_a:variant", "utf8")
      .digest("hex")
      .slice(0, 16);

    expect(result.cohorts).toEqual([
      {
        cohortKey: "exp_a:control",
        bucketHash: expectedHash0,
        exposures: 1000,
        outcomeTotal: 125,
        conversionRate: 0.125,
      },
      {
        cohortKey: "exp_a:variant",
        bucketHash: expectedHash1,
        exposures: 2000,
        outcomeTotal: 340,
        conversionRate: 0.17,
      },
    ]);

    expect(result.totalExposures).toBe(3000);
    expect(result.totalOutcome).toBe(465);
    expect(result.estimatedRollupMs).toBe(350);
    expect(result.estimatedRollupMs).toBeLessThan(5000);
    expect(result.slaMet).toBe(true);
    expect(result.auditChecksum).toBe(repeat.auditChecksum);
    expect(result.bridgeSignature).toBe(repeat.bridgeSignature);
  });

  it("throws when arrowTlsEnabled is false", () => {
    const insecureInput: FederatedMetricBridgeInput = {
      ...baseInput,
      arrowTlsEnabled: false,
    };

    expect(() =>
      computeJoinFreeFederatedRollup(insecureInput, testSecret),
    ).toThrow("Invalid transport security");
  });

  it("throws when cohorts are empty or contain negative exposures", () => {
    expect(() =>
      computeJoinFreeFederatedRollup({ ...baseInput, cohorts: [] }, testSecret),
    ).toThrow("Invalid cohorts");

    expect(() =>
      computeJoinFreeFederatedRollup(
        {
          ...baseInput,
          cohorts: [{ cohortKey: "exp_b:bad", exposures: -5, outcomeTotal: 1 }],
        },
        testSecret,
      ),
    ).toThrow("Invalid cohorts");
  });

  it("zeroes outcomes and uses exposure_only_fallback in degraded mode", () => {
    const result = computeJoinFreeFederatedRollup(baseInput, testSecret, true);

    expect(result.bridgeMode).toBe("exposure_only_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.totalExposures).toBe(3000);
    expect(result.totalOutcome).toBe(0);
    expect(result.cohorts.every((c) => c.outcomeTotal === 0)).toBe(true);
    expect(result.cohorts.every((c) => c.conversionRate === 0)).toBe(true);
  });

  it("handles zero exposures without division by zero", () => {
    const zeroExposureInput: FederatedMetricBridgeInput = {
      ...baseInput,
      cohorts: [{ cohortKey: "exp_c:empty", exposures: 0, outcomeTotal: 0 }],
    };

    const result = computeJoinFreeFederatedRollup(
      zeroExposureInput,
      testSecret,
    );

    expect(result.cohorts[0].conversionRate).toBe(0);
    expect(result.totalExposures).toBe(0);
    expect(result.totalOutcome).toBe(0);
  });

  it("produces verifiable HMAC-SHA256 bridgeSignature over auditChecksum", () => {
    const result = computeJoinFreeFederatedRollup(baseInput, testSecret);
    const otherResult = computeJoinFreeFederatedRollup(
      baseInput,
      "different-ephemeral-signing-secret",
    );

    const expectedSignature = createHmac("sha256", testSecret)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.bridgeSignature).toBe(expectedSignature);
    expect(result.bridgeSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(otherResult.bridgeSignature).not.toBe(result.bridgeSignature);
  });
});
