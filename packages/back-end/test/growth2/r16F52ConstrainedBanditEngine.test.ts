import { createHmac } from "node:crypto";
import {
  ConstrainedBanditInput,
  selectConstrainedBanditArm,
} from "../../src/services/growth2/r16F52ConstrainedBanditEngine";

describe("r16F52ConstrainedBanditEngine", () => {
  const signingSecret = "test-signing-secret-r16-f52";

  const baseInput: ConstrainedBanditInput = {
    tenantId: "tenant-growth-1",
    banditKey: "checkout-pricing-guard",
    minMarginFloor: 0.25,
    currentLambda: 0.4,
    dualStepSize: 0.1,
    arms: [
      {
        armId: "arm-high-lift-unsafe",
        expectedLift: 0.35,
        ucbBonus: 0.08,
        expectedMargin: 0.18,
      },
      {
        armId: "arm-best-feasible",
        expectedLift: 0.2,
        ucbBonus: 0.05,
        expectedMargin: 0.28,
      },
      {
        armId: "arm-highest-margin",
        expectedLift: 0.11,
        ucbBonus: 0.02,
        expectedMargin: 0.42,
      },
    ],
  };

  it("blocks high-lift arm violating margin floor and picks best feasible arm", () => {
    const result = selectConstrainedBanditArm(baseInput, signingSecret);

    expect(result.selectedArmId).toBe("arm-best-feasible");
    expect(result.selectedExpectedLift).toBe(0.2);
    expect(result.selectedExpectedMargin).toBe(0.28);
    expect(result.marginBreaches).toBe(0);
    expect(result.selectionMode).toBe("primal_dual_linucb");
    expect(result.degradedFallback).toBe(false);
    expect(result.nextLambda).toBe(0.397);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when no arm meets minMarginFloor", () => {
    const unsafeInput: ConstrainedBanditInput = {
      ...baseInput,
      minMarginFloor: 0.5,
    };

    expect(() =>
      selectConstrainedBanditArm(unsafeInput, signingSecret),
    ).toThrow("Invalid margin guardrail: no feasible arm meets minMarginFloor");
  });

  it("picks highest margin safe arm in degraded mode without changing lambda", () => {
    const result = selectConstrainedBanditArm(baseInput, signingSecret, true);

    expect(result.selectedArmId).toBe("arm-highest-margin");
    expect(result.selectedExpectedMargin).toBe(0.42);
    expect(result.marginBreaches).toBe(0);
    expect(result.selectionMode).toBe("max_margin_safe_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.nextLambda).toBe(baseInput.currentLambda);
  });

  it("verifies HMAC-SHA256 banditSignature against auditChecksum", () => {
    const result = selectConstrainedBanditArm(baseInput, signingSecret);
    const expectedSignature = createHmac("sha256", signingSecret)
      .update(result.auditChecksum)
      .digest("hex");
    const wrongSignature = createHmac("sha256", "different-secret")
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.banditSignature).toBe(expectedSignature);
    expect(result.banditSignature).not.toBe(wrongSignature);
    expect(result.banditSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws on invalid inputs such as empty arms or non-positive dualStepSize", () => {
    expect(() =>
      selectConstrainedBanditArm({ ...baseInput, arms: [] }, signingSecret),
    ).toThrow("Invalid constrained bandit inputs");

    expect(() =>
      selectConstrainedBanditArm(
        { ...baseInput, dualStepSize: 0 },
        signingSecret,
      ),
    ).toThrow("Invalid constrained bandit inputs");

    expect(() =>
      selectConstrainedBanditArm(
        { ...baseInput, dualStepSize: 1.5 },
        signingSecret,
      ),
    ).toThrow("Invalid constrained bandit inputs");
  });
});
