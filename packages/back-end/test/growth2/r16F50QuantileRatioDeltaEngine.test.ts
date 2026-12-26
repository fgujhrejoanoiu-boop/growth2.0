import { createHash, createHmac } from "node:crypto";
import {
  computeQuantileAndRatioDelta,
  type QuantileRatioDeltaInput,
} from "../../src/services/growth2/r16F50QuantileRatioDeltaEngine";

describe("r16F50QuantileRatioDeltaEngine", () => {
  const testSecret = "unit-test-ephemeral-signing-key";

  it("computes accurate p50/p95/p99, ratioEstimate, and finite delta-method SE", () => {
    const input: QuantileRatioDeltaInput = {
      tenantId: "tenant-alpha",
      metricKey: "revenue_per_session",
      values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
      denominators: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      trimPct: 0,
    };

    const result = computeQuantileAndRatioDelta(input, testSecret);

    expect(result.engineMode).toBe("winsorized_quantile_delta");
    expect(result.degradedFallback).toBe(false);
    expect(result.sampleSize).toBe(10);
    expect(result.p50).toBeCloseTo(55, 6);
    expect(result.p95).toBeCloseTo(95.5, 6);
    expect(result.p99).toBeCloseTo(99.1, 6);
    expect(result.quantiles).toEqual({
      p50: result.p50,
      p95: result.p95,
      p99: result.p99,
    });
    expect(result.ratioEstimate).toBeCloseTo(10, 6);
    expect(Number.isFinite(result.ratioStandardError)).toBe(true);
    expect(result.ratioStandardError).toBeCloseTo(0, 6);
  });

  it("clamps extreme outliers via symmetric winsorization when trimPct > 0", () => {
    const baseInput: QuantileRatioDeltaInput = {
      tenantId: "tenant-beta",
      metricKey: "checkout_latency_ms",
      values: [1, 10, 12, 14, 15, 16, 18, 20, 22, 10000],
      denominators: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
      trimPct: 0,
    };

    const rawResult = computeQuantileAndRatioDelta(baseInput, testSecret);
    const trimmedResult = computeQuantileAndRatioDelta(
      { ...baseInput, trimPct: 0.1 },
      testSecret,
    );

    expect(trimmedResult.winsorizedLowerBound).toBe(10);
    expect(trimmedResult.winsorizedUpperBound).toBe(22);
    expect(trimmedResult.p99).toBeLessThan(rawResult.p99);
    expect(trimmedResult.p99).toBe(22);
    expect(trimmedResult.p95).toBe(22);
  });

  it("throws when denominator mean is zero", () => {
    const input: QuantileRatioDeltaInput = {
      tenantId: "tenant-gamma",
      metricKey: "bad_ratio",
      values: [10, 20, 30, 40],
      denominators: [-2, -1, 1, 2],
      trimPct: 0,
    };

    expect(() => computeQuantileAndRatioDelta(input, testSecret)).toThrow(
      /Invalid denominator mean/,
    );
  });

  it("throws on invalid lengths or out-of-range trimPct", () => {
    expect(() =>
      computeQuantileAndRatioDelta(
        {
          tenantId: "tenant-delta",
          metricKey: "short_array",
          values: [1, 2, 3],
          denominators: [1, 2, 3],
          trimPct: 0,
        },
        testSecret,
      ),
    ).toThrow(/Invalid quantile inputs/);

    expect(() =>
      computeQuantileAndRatioDelta(
        {
          tenantId: "tenant-delta",
          metricKey: "length_mismatch",
          values: [1, 2, 3, 4],
          denominators: [1, 2, 3, 4, 5],
          trimPct: 0,
        },
        testSecret,
      ),
    ).toThrow(/Invalid quantile inputs/);

    expect(() =>
      computeQuantileAndRatioDelta(
        {
          tenantId: "tenant-delta",
          metricKey: "bad_trim",
          values: [1, 2, 3, 4],
          denominators: [1, 2, 3, 4],
          trimPct: 0.3,
        },
        testSecret,
      ),
    ).toThrow(/Invalid quantile inputs/);
  });

  it("sets simple_mean_fallback when degraded mode is enabled", () => {
    const input: QuantileRatioDeltaInput = {
      tenantId: "tenant-epsilon",
      metricKey: "degraded_metric",
      values: [10, 20, 30, 1000],
      denominators: [1, 1, 1, 1],
      trimPct: 0.25,
    };

    const result = computeQuantileAndRatioDelta(input, testSecret, true);

    expect(result.engineMode).toBe("simple_mean_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.p99).toBeGreaterThan(900);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 deltaSignature", () => {
    const input: QuantileRatioDeltaInput = {
      tenantId: "tenant-zeta",
      metricKey: "signed_metric",
      values: [12, 18, 25, 40, 60],
      denominators: [2, 3, 5, 4, 6],
      trimPct: 0.1,
    };

    const result = computeQuantileAndRatioDelta(input, testSecret);

    const expectedPayload = JSON.stringify({
      tenantId: result.tenantId,
      metricKey: result.metricKey,
      sampleSize: result.sampleSize,
      trimPct: result.trimPct,
      p50: result.p50,
      p95: result.p95,
      p99: result.p99,
      meanY: result.meanY,
      meanX: result.meanX,
      ratioEstimate: result.ratioEstimate,
      ratioStandardError: result.ratioStandardError,
      engineMode: result.engineMode,
      degradedFallback: result.degradedFallback,
    });
    const expectedChecksum = createHash("sha256")
      .update(expectedPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", testSecret)
      .update(expectedChecksum)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.deltaSignature).toBe(expectedSignature);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.deltaSignature).toMatch(/^[0-9a-f]{64}$/);
  });
});
