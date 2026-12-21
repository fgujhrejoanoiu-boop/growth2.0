import { createHash, createHmac } from "node:crypto";
import {
  DmlCausalInput,
  estimateDmlCausalEffect,
} from "../../src/services/growth2/r16F45DmlCausalEstimatorEngine";

describe("r16F45DmlCausalEstimatorEngine", () => {
  const testSecret = "test-signing-secret-r16-f45";

  it("recovers known true causal effect theta = 2.0 on synthetic orthogonal residuals with finite SE and 95% CI", () => {
    // Orthogonal noise: sum(t_i * noise_i) = (-2)*(0.5) + (-1)*(-1) + (1)*(-1) + (2)*(0.5) = 0
    const input: DmlCausalInput = {
      tenantId: "tenant-alpha",
      experimentKey: "exp-pricing-dml",
      folds: 5,
      residuals: [
        { treatmentResidual: -2, outcomeResidual: -4 + 0.5 },
        { treatmentResidual: -1, outcomeResidual: -2 - 1.0 },
        { treatmentResidual: 1, outcomeResidual: 2 - 1.0 },
        { treatmentResidual: 2, outcomeResidual: 4 + 0.5 },
      ],
    };

    const result = estimateDmlCausalEffect(input, testSecret);

    expect(result.theta).toBeCloseTo(2.0, 10);
    expect(Number.isFinite(result.standardError)).toBe(true);
    expect(result.standardError).toBeGreaterThan(0);
    expect(Number.isFinite(result.ci95Lower)).toBe(true);
    expect(Number.isFinite(result.ci95Upper)).toBe(true);
    expect(result.ci95Lower).toBeLessThan(result.theta);
    expect(result.ci95Upper).toBeGreaterThan(result.theta);
    expect(result.ci95Lower).toBeCloseTo(
      result.theta - 1.96 * result.standardError,
      10,
    );
    expect(result.ci95Upper).toBeCloseTo(
      result.theta + 1.96 * result.standardError,
      10,
    );
    expect(result.sensitivityBound).toBe(
      Number((Math.abs(result.theta) / (1 + result.standardError)).toFixed(6)),
    );
    expect(result.sampleSize).toBe(4);
    expect(result.estimatorMode).toBe("neyman_orthogonal_dml");
    expect(result.degradedFallback).toBe(false);
    expect("residuals" in result).toBe(false);
  });

  it("throws when treatment residuals have zero variance", () => {
    const input: DmlCausalInput = {
      tenantId: "tenant-alpha",
      experimentKey: "exp-zero-var",
      folds: 4,
      residuals: [
        { treatmentResidual: 0, outcomeResidual: 1 },
        { treatmentResidual: 0, outcomeResidual: 2 },
        { treatmentResidual: 0, outcomeResidual: 3 },
        { treatmentResidual: 0, outcomeResidual: 4 },
      ],
    };

    expect(() => estimateDmlCausalEffect(input, testSecret)).toThrow(
      "Invalid residual variance",
    );
  });

  it("throws when folds is invalid", () => {
    const baseResiduals = [
      { treatmentResidual: -2, outcomeResidual: -4 },
      { treatmentResidual: -1, outcomeResidual: -2 },
      { treatmentResidual: 1, outcomeResidual: 2 },
      { treatmentResidual: 2, outcomeResidual: 4 },
    ];

    expect(() =>
      estimateDmlCausalEffect(
        {
          tenantId: "tenant-alpha",
          experimentKey: "exp-folds",
          folds: 1,
          residuals: baseResiduals,
        },
        testSecret,
      ),
    ).toThrow("Invalid folds");

    expect(() =>
      estimateDmlCausalEffect(
        {
          tenantId: "tenant-alpha",
          experimentKey: "exp-folds",
          folds: 21,
          residuals: baseResiduals,
        },
        testSecret,
      ),
    ).toThrow("Invalid folds");

    expect(() =>
      estimateDmlCausalEffect(
        {
          tenantId: "tenant-alpha",
          experimentKey: "exp-folds",
          folds: 2.5,
          residuals: baseResiduals,
        },
        testSecret,
      ),
    ).toThrow("Invalid folds");
  });

  it("throws when residuals length is less than 4", () => {
    const input: DmlCausalInput = {
      tenantId: "tenant-alpha",
      experimentKey: "exp-small",
      folds: 3,
      residuals: [
        { treatmentResidual: -1, outcomeResidual: -2 },
        { treatmentResidual: 1, outcomeResidual: 2 },
        { treatmentResidual: 2, outcomeResidual: 4 },
      ],
    };

    expect(() => estimateDmlCausalEffect(input, testSecret)).toThrow(
      "Invalid sample size",
    );
  });

  it("sets naive_unadjusted_fallback when degraded mode is true", () => {
    const input: DmlCausalInput = {
      tenantId: "tenant-alpha",
      experimentKey: "exp-degraded",
      folds: 5,
      residuals: [
        { treatmentResidual: -2, outcomeResidual: -4 },
        { treatmentResidual: -1, outcomeResidual: -2 },
        { treatmentResidual: 1, outcomeResidual: 2 },
        { treatmentResidual: 2, outcomeResidual: 4 },
      ],
    };

    const result = estimateDmlCausalEffect(input, testSecret, true);

    expect(result.estimatorMode).toBe("naive_unadjusted_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.theta).toBeCloseTo(2.0, 10);
  });

  it("produces deterministic SHA-256 auditChecksum and verifiable HMAC-SHA256 causalSignature", () => {
    const input: DmlCausalInput = {
      tenantId: "tenant-beta",
      experimentKey: "exp-signing",
      folds: 4,
      residuals: [
        { treatmentResidual: -2, outcomeResidual: -4 },
        { treatmentResidual: -1, outcomeResidual: -2 },
        { treatmentResidual: 1, outcomeResidual: 2 },
        { treatmentResidual: 2, outcomeResidual: 4 },
      ],
    };

    const result = estimateDmlCausalEffect(input, testSecret);
    const otherSecretResult = estimateDmlCausalEffect(
      input,
      "different-signing-secret",
    );

    const expectedPayload = JSON.stringify({
      tenantId: result.tenantId,
      experimentKey: result.experimentKey,
      folds: result.folds,
      sampleSize: result.sampleSize,
      theta: result.theta,
      standardError: result.standardError,
      ci95Lower: result.ci95Lower,
      ci95Upper: result.ci95Upper,
      sensitivityBound: result.sensitivityBound,
      estimatorMode: result.estimatorMode,
      degradedFallback: result.degradedFallback,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", testSecret)
      .update(expectedChecksum)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.causalSignature).toBe(expectedSignature);
    expect(result.causalSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.causalSignature).not.toBe(result.causalSignature);
  });
});
