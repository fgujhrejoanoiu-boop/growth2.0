import {
  SequentialTestInput,
  evaluateAlwaysValidSequentialTest,
} from "back-end/src/services/growth2/r16F04SequentialEngine";

describe("r16F04SequentialEngine", () => {
  const baseInput: SequentialTestInput = {
    controlN: 5000,
    treatmentN: 5000,
    controlMean: 0.1,
    treatmentMean: 0.15,
    controlVariance: 0.09,
    treatmentVariance: 0.1275,
    alpha: 0.05,
    tauSq: 0.0025,
  };

  it("rejects the null hypothesis for a strong positive lift with alwaysValidPValue <= alpha", () => {
    const result = evaluateAlwaysValidSequentialTest(baseInput);

    expect(result.decision).toBe("reject_null");
    expect(result.fallbackApplied).toBe(false);
    expect(result.effectEstimate).toBeCloseTo(0.05, 10);
    expect(result.alwaysValidPValue).toBeLessThanOrEqual(baseInput.alpha);
    expect(result.lambda).toBeGreaterThanOrEqual(1 / baseInput.alpha);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("continues when there is a null effect", () => {
    const result = evaluateAlwaysValidSequentialTest({
      ...baseInput,
      treatmentMean: baseInput.controlMean,
    });

    expect(result.decision).toBe("continue");
    expect(result.fallbackApplied).toBe(false);
    expect(result.effectEstimate).toBe(0);
    expect(result.alwaysValidPValue).toBe(1);
    expect(result.lambda).toBeLessThan(1);
    expect(result.ciLower).toBeLessThan(0);
    expect(result.ciUpper).toBeGreaterThan(0);
  });

  it("produces an always-valid confidence sequence that covers the true effect and excludes 0 when rejected", () => {
    const result = evaluateAlwaysValidSequentialTest(baseInput);

    expect(result.decision).toBe("reject_null");
    expect(result.ciLower).toBeGreaterThan(0);
    expect(result.ciLower).toBeLessThan(result.effectEstimate);
    expect(result.ciUpper).toBeGreaterThan(result.effectEstimate);
  });

  it("exhibits monotonicity with increasing sample size for a fixed positive lift", () => {
    const small = evaluateAlwaysValidSequentialTest({
      ...baseInput,
      controlN: 200,
      treatmentN: 200,
      treatmentMean: 0.12,
    });
    const medium = evaluateAlwaysValidSequentialTest({
      ...baseInput,
      controlN: 1000,
      treatmentN: 1000,
      treatmentMean: 0.12,
    });
    const large = evaluateAlwaysValidSequentialTest({
      ...baseInput,
      controlN: 5000,
      treatmentN: 5000,
      treatmentMean: 0.12,
    });

    expect(medium.lambda).toBeGreaterThan(small.lambda);
    expect(large.lambda).toBeGreaterThan(medium.lambda);
    expect(medium.alwaysValidPValue).toBeLessThanOrEqual(
      small.alwaysValidPValue,
    );
    expect(large.alwaysValidPValue).toBeLessThanOrEqual(
      medium.alwaysValidPValue,
    );
    expect(medium.ciRadius).toBeLessThan(small.ciRadius);
    expect(large.ciRadius).toBeLessThan(medium.ciRadius);
  });

  it("throws descriptive errors for invalid sample sizes", () => {
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, controlN: 0 }),
    ).toThrow(/controlN/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, controlN: -10 }),
    ).toThrow(/controlN/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, treatmentN: 0 }),
    ).toThrow(/treatmentN/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({
        ...baseInput,
        treatmentN: Number.NaN,
      }),
    ).toThrow(/treatmentN/i);
  });

  it("throws descriptive errors for invalid variances and tauSq", () => {
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, controlVariance: 0 }),
    ).toThrow(/controlVariance/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({
        ...baseInput,
        treatmentVariance: -0.1,
      }),
    ).toThrow(/treatmentVariance/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, tauSq: 0 }),
    ).toThrow(/tauSq/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({
        ...baseInput,
        tauSq: Number.POSITIVE_INFINITY,
      }),
    ).toThrow(/tauSq/i);
  });

  it("throws descriptive errors for invalid alpha values outside (0, 1)", () => {
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, alpha: 0 }),
    ).toThrow(/alpha/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, alpha: 1 }),
    ).toThrow(/alpha/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, alpha: -0.05 }),
    ).toThrow(/alpha/i);
    expect(() =>
      evaluateAlwaysValidSequentialTest({ ...baseInput, alpha: 1.5 }),
    ).toThrow(/alpha/i);
  });

  it("falls back deterministically to conservative continue in [SES-2] degraded mode", () => {
    const normal = evaluateAlwaysValidSequentialTest(baseInput, false);
    const degraded = evaluateAlwaysValidSequentialTest(baseInput, true);

    expect(normal.decision).toBe("reject_null");
    expect(degraded.decision).toBe("continue");
    expect(degraded.fallbackApplied).toBe(true);
    expect(degraded.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(degraded.auditChecksum).not.toBe(normal.auditChecksum);
  });

  it("produces a deterministic SHA-256 audit checksum for identical inputs and changes on input mutation", () => {
    const first = evaluateAlwaysValidSequentialTest(baseInput);
    const second = evaluateAlwaysValidSequentialTest({ ...baseInput });
    const mutated = evaluateAlwaysValidSequentialTest({
      ...baseInput,
      alpha: 0.01,
    });

    expect(first.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(first.auditChecksum).toBe(second.auditChecksum);
    expect(mutated.auditChecksum).not.toBe(first.auditChecksum);
  });
});
