import { createHmac } from "node:crypto";
import {
  CanaryRampGovernorInput,
  evaluateCanaryRampGovernor,
} from "../../src/services/growth2/r16F64CanaryRampGovernorEngine";

describe("r16F64CanaryRampGovernorEngine", () => {
  const signingSecret = "test-signing-secret-r16-f64";

  const baseInput: CanaryRampGovernorInput = {
    tenantId: "org_test_123",
    rolloutKey: "checkout-v2-canary",
    currentPct: 10,
    rampSchedulePct: [5, 10, 25, 50, 100],
    sampleSize: 2000,
    minSampleSize: 1000,
    baseline5xxPct: 0.5,
    observed5xxPct: 0.6,
    max5xxDeltaPct: 2.0,
  };

  it("advances to the next ramp step when healthy and sample >= minSampleSize", () => {
    const result = evaluateCanaryRampGovernor(baseInput, signingSecret);

    expect(result.rolloutKey).toBe("checkout-v2-canary");
    expect(result.decision).toBe("ADVANCE");
    expect(result.currentPct).toBe(10);
    expect(result.nextPct).toBe(25);
    expect(result.delta5xxPct).toBe(0.1);
    expect(result.reason).toBe("Healthy canary advancing to next ramp step");
    expect(result.degradedFallback).toBe(false);
  });

  it("holds at currentPct when already at the maximum ramp step", () => {
    const result = evaluateCanaryRampGovernor(
      { ...baseInput, currentPct: 100 },
      signingSecret,
    );

    expect(result.decision).toBe("ADVANCE");
    expect(result.nextPct).toBe(100);
  });

  it("holds when sampleSize is below minSampleSize", () => {
    const result = evaluateCanaryRampGovernor(
      { ...baseInput, sampleSize: 999 },
      signingSecret,
    );

    expect(result.decision).toBe("HOLD_MIN_SAMPLE");
    expect(result.nextPct).toBe(10);
    expect(result.reason).toBe("Minimum sample gate not yet met");
    expect(result.degradedFallback).toBe(false);
  });

  it("auto-halts to 0% on +2% 5xx delta even when degraded is true", () => {
    const result = evaluateCanaryRampGovernor(
      {
        ...baseInput,
        baseline5xxPct: 0.5,
        observed5xxPct: 2.5,
        max5xxDeltaPct: 2.0,
      },
      signingSecret,
      true,
    );

    expect(result.decision).toBe("AUTO_HALT");
    expect(result.nextPct).toBe(0);
    expect(result.delta5xxPct).toBe(2);
    expect(result.reason).toBe("5xx blast-radius threshold breached");
    expect(result.degradedFallback).toBe(true);
  });

  it("freezes the ramp in degraded mode when 5xx delta is within threshold", () => {
    const result = evaluateCanaryRampGovernor(
      { ...baseInput, sampleSize: 5000 },
      signingSecret,
      true,
    );

    expect(result.decision).toBe("HOLD_SAFE_FALLBACK");
    expect(result.nextPct).toBe(10);
    expect(result.reason).toBe("Degraded mode ramp freeze");
    expect(result.degradedFallback).toBe(true);
  });

  it("produces a valid SHA-256 auditChecksum and verifiable HMAC-SHA256 signature", () => {
    const result = evaluateCanaryRampGovernor(baseInput, signingSecret);

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.governorSignature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", signingSecret)
      .update(result.auditChecksum)
      .digest("hex");
    expect(result.governorSignature).toBe(expectedSignature);

    const wrongSignature = createHmac("sha256", "different-secret")
      .update(result.auditChecksum)
      .digest("hex");
    expect(result.governorSignature).not.toBe(wrongSignature);
  });

  it("throws on invalid numeric bounds or unsorted/empty rampSchedulePct", () => {
    expect(() =>
      evaluateCanaryRampGovernor(
        { ...baseInput, currentPct: 101 },
        signingSecret,
      ),
    ).toThrow("Invalid canary ramp governor inputs");

    expect(() =>
      evaluateCanaryRampGovernor(
        { ...baseInput, rampSchedulePct: [] },
        signingSecret,
      ),
    ).toThrow("Invalid canary ramp governor inputs");

    expect(() =>
      evaluateCanaryRampGovernor(
        { ...baseInput, rampSchedulePct: [25, 10, 50] },
        signingSecret,
      ),
    ).toThrow("Invalid canary ramp governor inputs");

    expect(() =>
      evaluateCanaryRampGovernor(
        { ...baseInput, minSampleSize: 0 },
        signingSecret,
      ),
    ).toThrow("Invalid canary ramp governor inputs");

    expect(() =>
      evaluateCanaryRampGovernor(
        { ...baseInput, max5xxDeltaPct: 0 },
        signingSecret,
      ),
    ).toThrow("Invalid canary ramp governor inputs");
  });
});
