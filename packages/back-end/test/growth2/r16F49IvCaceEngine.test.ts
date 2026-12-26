import { createHash, createHmac } from "node:crypto";
import {
  computeIvCaceEstimate,
  IvCaceInput,
} from "../../src/services/growth2/r16F49IvCaceEngine";

describe("r16F49IvCaceEngine", () => {
  const testSecret = "test-signing-secret-r16-f49";

  const baseInput: IvCaceInput = {
    tenantId: "tenant-alpha",
    experimentKey: "exp-iv-onboarding-v1",
    ittLift: 0.3,
    ittStandardError: 0.03,
    complianceRate: 0.15,
    firstStageFStat: 24.5,
  };

  it("recovers exact Wald/2SLS CACE estimate when firstStageFStat > 10", () => {
    const result = computeIvCaceEstimate(baseInput, testSecret);

    expect(result.caceLift).toBe(2.0);
    expect(result.caceStandardError).toBe(0.2);
    expect(result.ci95Lower).toBe(Number((2.0 - 1.96 * 0.2).toFixed(6)));
    expect(result.ci95Upper).toBe(Number((2.0 + 1.96 * 0.2).toFixed(6)));
    expect(result.estimatorMode).toBe("wald_2sls_cace");
    expect(result.degradedFallback).toBe(false);
    expect(result.strongInstrumentVerified).toBe(true);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.caceSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws on weak instrument when firstStageFStat <= 10 and not degraded", () => {
    expect(() =>
      computeIvCaceEstimate({ ...baseInput, firstStageFStat: 10 }, testSecret),
    ).toThrow("Invalid weak instrument: firstStageFStat must exceed 10");

    expect(() =>
      computeIvCaceEstimate({ ...baseInput, firstStageFStat: 4.2 }, testSecret),
    ).toThrow("Invalid weak instrument: firstStageFStat must exceed 10");
  });

  it("throws on invalid complianceRate values", () => {
    expect(() =>
      computeIvCaceEstimate({ ...baseInput, complianceRate: 0 }, testSecret),
    ).toThrow("Invalid complianceRate");

    expect(() =>
      computeIvCaceEstimate({ ...baseInput, complianceRate: -0.1 }, testSecret),
    ).toThrow("Invalid complianceRate");

    expect(() =>
      computeIvCaceEstimate({ ...baseInput, complianceRate: 1.01 }, testSecret),
    ).toThrow("Invalid complianceRate");

    expect(() =>
      computeIvCaceEstimate(
        { ...baseInput, complianceRate: Number.NaN },
        testSecret,
      ),
    ).toThrow("Invalid complianceRate");
  });

  it("falls back to ITT estimate in degraded mode even with weak instrument", () => {
    const result = computeIvCaceEstimate(
      { ...baseInput, firstStageFStat: 5.0 },
      testSecret,
      true,
    );

    expect(result.caceLift).toBe(0.3);
    expect(result.caceStandardError).toBe(0.03);
    expect(result.ci95Lower).toBe(Number((0.3 - 1.96 * 0.03).toFixed(6)));
    expect(result.ci95Upper).toBe(Number((0.3 + 1.96 * 0.03).toFixed(6)));
    expect(result.estimatorMode).toBe("itt_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.strongInstrumentVerified).toBe(false);
  });

  it("throws on invalid ittStandardError, negative F-stat, or empty signingSecret", () => {
    expect(() =>
      computeIvCaceEstimate({ ...baseInput, ittStandardError: 0 }, testSecret),
    ).toThrow("Invalid ittStandardError");

    expect(() =>
      computeIvCaceEstimate(
        { ...baseInput, firstStageFStat: -1 },
        testSecret,
        true,
      ),
    ).toThrow("Invalid firstStageFStat");

    expect(() => computeIvCaceEstimate(baseInput, "   ")).toThrow(
      "Invalid signingSecret",
    );
  });

  it("computes verifiable SHA-256 auditChecksum and HMAC-SHA256 caceSignature", () => {
    const result = computeIvCaceEstimate(baseInput, testSecret);
    const otherSecretResult = computeIvCaceEstimate(
      baseInput,
      "different-signing-secret",
    );

    const expectedPayload = JSON.stringify({
      tenantId: result.tenantId,
      experimentKey: result.experimentKey,
      ittLift: result.ittLift,
      ittStandardError: result.ittStandardError,
      complianceRate: result.complianceRate,
      firstStageFStat: result.firstStageFStat,
      caceLift: result.caceLift,
      caceStandardError: result.caceStandardError,
      ci95Lower: result.ci95Lower,
      ci95Upper: result.ci95Upper,
      estimatorMode: result.estimatorMode,
      degradedFallback: result.degradedFallback,
      strongInstrumentVerified: result.strongInstrumentVerified,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload, "utf8")
      .digest("hex");
    const expectedSignature = createHmac("sha256", testSecret)
      .update(expectedPayload, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.caceSignature).toBe(expectedSignature);
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.caceSignature).not.toBe(result.caceSignature);
  });
});
