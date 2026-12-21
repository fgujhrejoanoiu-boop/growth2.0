import { createHmac } from "node:crypto";
import {
  computeHierarchicalBayesShrinkage,
  HierarchicalBayesInput,
} from "../../src/services/growth2/r16F72HierarchicalBayesPriorEngine";

describe("r16F72HierarchicalBayesPriorEngine", () => {
  const testSecret = "unit-test-hmac-secret-key";

  const baseInput: HierarchicalBayesInput = {
    tenantId: "tenant_org_001",
    surfaceKey: "checkout",
    priorMean: 0.02,
    priorVariance: 0.0004,
    observedLift: 0.12,
    observedVariance: 0.0016,
  };

  it("shrinks noisy small-sample observed lift toward the org surface prior", () => {
    const result = computeHierarchicalBayesShrinkage(baseInput, testSecret);

    // precisionPrior = 2500, precisionObs = 625, total = 3125
    // shrinkageWeight = 2500 / 3125 = 0.8
    // posteriorMean = (2500 * 0.02 + 625 * 0.12) / 3125 = 0.04
    // posteriorVariance = 1 / 3125 = 0.00032
    expect(result.surfaceKey).toBe("checkout");
    expect(result.priorMode).toBe("org_surface_empirical_bayes");
    expect(result.degradedFallback).toBe(false);
    expect(result.shrinkageWeight).toBe(0.8);
    expect(result.winnerCurseReductionPct).toBe(80);
    expect(result.posteriorMean).toBe(0.04);
    expect(result.posteriorVariance).toBe(0.00032);
    expect(result.posteriorMean).toBeLessThan(baseInput.observedLift);
    expect(result.posteriorMean).toBeGreaterThan(baseInput.priorMean);
  });

  it("trusts large-sample observations with tiny variance over the prior", () => {
    const largeSampleInput: HierarchicalBayesInput = {
      ...baseInput,
      surfaceKey: "onboarding",
      observedLift: 0.08,
      observedVariance: 0.000001,
    };

    const result = computeHierarchicalBayesShrinkage(
      largeSampleInput,
      testSecret,
    );

    expect(result.surfaceKey).toBe("onboarding");
    expect(result.shrinkageWeight).toBeCloseTo(0.0025, 4);
    expect(result.winnerCurseReductionPct).toBeCloseTo(0.25, 2);
    expect(result.posteriorMean).toBeCloseTo(0.07985, 5);
    expect(result.posteriorVariance).toBe(0.000001);
  });

  it("shrinks toward a conservative zero prior in degraded mode", () => {
    const result = computeHierarchicalBayesShrinkage(
      baseInput,
      testSecret,
      true,
    );

    // effectivePriorMean = 0
    // posteriorMean = (2500 * 0 + 625 * 0.12) / 3125 = 0.024
    expect(result.priorMode).toBe("conservative_zero_prior_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.shrinkageWeight).toBe(0.8);
    expect(result.winnerCurseReductionPct).toBe(80);
    expect(result.posteriorMean).toBe(0.024);
    expect(result.posteriorVariance).toBe(0.00032);
  });

  it("rejects empty surfaceKey and non-positive variances", () => {
    expect(() =>
      computeHierarchicalBayesShrinkage(
        { ...baseInput, surfaceKey: "   " },
        testSecret,
      ),
    ).toThrow("Invalid hierarchical Bayes inputs");

    expect(() =>
      computeHierarchicalBayesShrinkage(
        { ...baseInput, priorVariance: 0 },
        testSecret,
      ),
    ).toThrow("Invalid hierarchical Bayes inputs");

    expect(() =>
      computeHierarchicalBayesShrinkage(
        { ...baseInput, priorVariance: -0.01 },
        testSecret,
      ),
    ).toThrow("Invalid hierarchical Bayes inputs");

    expect(() =>
      computeHierarchicalBayesShrinkage(
        { ...baseInput, observedVariance: 0 },
        testSecret,
      ),
    ).toThrow("Invalid hierarchical Bayes inputs");

    expect(() =>
      computeHierarchicalBayesShrinkage(
        { ...baseInput, observedVariance: -0.002 },
        testSecret,
      ),
    ).toThrow("Invalid hierarchical Bayes inputs");
  });

  it("produces valid SHA-256 audit checksum and verifiable HMAC-SHA256 signature", () => {
    const result = computeHierarchicalBayesShrinkage(baseInput, testSecret);
    const otherSecretResult = computeHierarchicalBayesShrinkage(
      baseInput,
      "different-secret-key",
    );

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.priorSignature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", testSecret)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.priorSignature).toBe(expectedSignature);
    expect(result.auditChecksum).toBe(otherSecretResult.auditChecksum);
    expect(result.priorSignature).not.toBe(otherSecretResult.priorSignature);
  });
});
