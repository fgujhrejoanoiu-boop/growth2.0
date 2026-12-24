import { createHmac } from "node:crypto";
import {
  evaluateHypothesisPower,
  HypothesisPowerInput,
} from "../../src/services/growth2/r16F74HypothesisPowerAdvisorEngine";

const TEST_SIGNING_SECRET = "test-signing-secret-r16-f74";

function buildBaseInput(
  overrides: Partial<HypothesisPowerInput> = {},
): HypothesisPowerInput {
  return {
    tenantId: "tenant-growth2-001",
    hypothesisTitle: "Checkout CTA copy lift test",
    baselineRate: 0.1,
    mdeRelPct: 5,
    dailyTrafficPerVariant: 5000,
    plannedDurationDays: 14,
    alpha: 0.05,
    power: 0.8,
    ...overrides,
  };
}

describe("r16F74HypothesisPowerAdvisorEngine", () => {
  it("flags an underpowered short experiment", () => {
    const input = buildBaseInput({
      baselineRate: 0.05,
      mdeRelPct: 5,
      dailyTrafficPerVariant: 2000,
      plannedDurationDays: 7,
    });

    const result = evaluateHypothesisPower(input, TEST_SIGNING_SECRET);

    expect(result.isUnderpowered).toBe(true);
    expect(result.estimatedDays).toBeGreaterThan(input.plannedDurationDays);
    expect(result.advisorMode).toBe("explicit_mde_power_solver");
    expect(result.degradedFallback).toBe(false);
    expect(result.explicitFormula).toBe(
      "n = ceil((z_alpha + z_beta)^2 * (p0(1-p0) + p1(1-p1)) / (p1 - p0)^2)",
    );
  });

  it("approves an adequately powered experiment", () => {
    const input = buildBaseInput({
      baselineRate: 0.1,
      mdeRelPct: 10,
      dailyTrafficPerVariant: 5000,
      plannedDurationDays: 10,
    });

    const result = evaluateHypothesisPower(input, TEST_SIGNING_SECRET);

    expect(result.isUnderpowered).toBe(false);
    expect(result.estimatedDays).toBeLessThanOrEqual(input.plannedDurationDays);
    expect(result.requiredSamplePerVariant).toBeGreaterThan(0);
    expect(result.hypothesisTitle).toBe(input.hypothesisTitle);
  });

  it("inflates required sample by 1.25x in degraded mode", () => {
    const input = buildBaseInput();
    const normal = evaluateHypothesisPower(input, TEST_SIGNING_SECRET, false);
    const degraded = evaluateHypothesisPower(input, TEST_SIGNING_SECRET, true);

    expect(degraded.degradedFallback).toBe(true);
    expect(degraded.advisorMode).toBe("conservative_power_fallback");
    expect(degraded.requiredSamplePerVariant).toBe(
      Math.ceil(normal.requiredSamplePerVariant * 1.25),
    );
    expect(degraded.estimatedDays).toBe(
      Math.ceil(
        degraded.requiredSamplePerVariant / input.dailyTrafficPerVariant,
      ),
    );
  });

  it("rejects invalid baseline rates and invalid inputs", () => {
    expect(() =>
      evaluateHypothesisPower(
        buildBaseInput({ baselineRate: 0 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid hypothesis power inputs");

    expect(() =>
      evaluateHypothesisPower(
        buildBaseInput({ baselineRate: 1 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid hypothesis power inputs");

    expect(() =>
      evaluateHypothesisPower(
        buildBaseInput({ baselineRate: -0.05 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid hypothesis power inputs");

    expect(() =>
      evaluateHypothesisPower(
        buildBaseInput({ hypothesisTitle: "   " }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid hypothesis power inputs");
  });

  it("produces deterministic SHA-256 checksum and verifiable HMAC-SHA256 signature", () => {
    const input = buildBaseInput();
    const result = evaluateHypothesisPower(input, TEST_SIGNING_SECRET);

    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.advisorSignature).toMatch(/^[0-9a-f]{64}$/);

    const expectedCanonicalPayload = JSON.stringify({
      tenantId: input.tenantId,
      hypothesisTitle: input.hypothesisTitle,
      baselineRate: input.baselineRate,
      mdeRelPct: input.mdeRelPct,
      alpha: input.alpha ?? 0.05,
      power: input.power ?? 0.8,
      dailyTrafficPerVariant: input.dailyTrafficPerVariant,
      plannedDurationDays: input.plannedDurationDays,
      requiredSamplePerVariant: result.requiredSamplePerVariant,
      estimatedDays: result.estimatedDays,
      isUnderpowered: result.isUnderpowered,
      explicitFormula: result.explicitFormula,
      advisorMode: result.advisorMode,
      degradedFallback: result.degradedFallback,
    });

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedCanonicalPayload, "utf8")
      .digest("hex");

    expect(result.advisorSignature).toBe(expectedSignature);

    const otherSecretResult = evaluateHypothesisPower(
      input,
      "different-signing-secret",
    );
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.advisorSignature).not.toBe(
      result.advisorSignature,
    );
  });
});
