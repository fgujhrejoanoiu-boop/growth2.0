import { createHmac } from "node:crypto";
import {
  evaluatePromptCanaryGate,
  PromptCanaryGateInput,
} from "../../src/services/growth2/r16F59PromptCanaryGateEngine";

const TEST_SIGNING_SECRET = "test-canary-gate-signing-secret-v1";

function buildValidInput(
  overrides: Partial<PromptCanaryGateInput> = {},
): PromptCanaryGateInput {
  return {
    tenantId: "tenant-acme",
    promptVersionId: "prompt-v2.4.0",
    dwellMinutes: 15,
    hallucinationRate: 0.01,
    maxHallucinationRate: 0.03,
    costPer1kTokensUsd: 0.004,
    maxCostPer1kTokensUsd: 0.01,
    ...overrides,
  };
}

describe("evaluatePromptCanaryGate", () => {
  it("promotes when dwell >= 15 and all guardrails pass", () => {
    const result = evaluatePromptCanaryGate(
      buildValidInput({ dwellMinutes: 20 }),
      TEST_SIGNING_SECRET,
    );

    expect(result.promptVersionId).toBe("prompt-v2.4.0");
    expect(result.decision).toBe("PROMOTE");
    expect(result.reason).toBe("All guardrails and 15m dwell satisfied");
    expect(result.dwellGuardMet).toBe(true);
    expect(result.hallucinationBreach).toBe(false);
    expect(result.costBreach).toBe(false);
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.gateSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("holds when dwell < 15 minutes and guardrails pass", () => {
    const result = evaluatePromptCanaryGate(
      buildValidInput({ dwellMinutes: 14.9 }),
      TEST_SIGNING_SECRET,
    );

    expect(result.decision).toBe("HOLD_DWELL");
    expect(result.reason).toBe("Minimum 15-minute dwell guard not met");
    expect(result.dwellGuardMet).toBe(false);
    expect(result.hallucinationBreach).toBe(false);
    expect(result.costBreach).toBe(false);
    expect(result.degradedFallback).toBe(false);
  });

  it("halts on hallucination breach even when degraded mode is enabled", () => {
    const result = evaluatePromptCanaryGate(
      buildValidInput({ hallucinationRate: 0.05, maxHallucinationRate: 0.03 }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.decision).toBe("ROLLBACK_HALT");
    expect(result.reason).toBe("Guardrail breached");
    expect(result.hallucinationBreach).toBe(true);
    expect(result.costBreach).toBe(false);
    expect(result.degradedFallback).toBe(true);
  });

  it("halts on cost breach even when degraded mode is enabled", () => {
    const result = evaluatePromptCanaryGate(
      buildValidInput({
        costPer1kTokensUsd: 0.015,
        maxCostPer1kTokensUsd: 0.01,
      }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.decision).toBe("ROLLBACK_HALT");
    expect(result.reason).toBe("Guardrail breached");
    expect(result.hallucinationBreach).toBe(false);
    expect(result.costBreach).toBe(true);
    expect(result.degradedFallback).toBe(true);
  });

  it("holds in degraded mode when guardrails pass and dwell >= 15", () => {
    const result = evaluatePromptCanaryGate(
      buildValidInput({ dwellMinutes: 30 }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.decision).toBe("HOLD_DWELL");
    expect(result.reason).toBe("Degraded mode safe hold");
    expect(result.dwellGuardMet).toBe(true);
    expect(result.hallucinationBreach).toBe(false);
    expect(result.costBreach).toBe(false);
    expect(result.degradedFallback).toBe(true);
  });

  it("produces a verifiable HMAC-SHA256 gateSignature over auditChecksum", () => {
    const result = evaluatePromptCanaryGate(
      buildValidInput(),
      TEST_SIGNING_SECRET,
    );

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.gateSignature).toBe(expectedSignature);

    const wrongSignature = createHmac("sha256", "different-secret")
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.gateSignature).not.toBe(wrongSignature);
  });

  it("throws on invalid numeric bounds", () => {
    expect(() =>
      evaluatePromptCanaryGate(
        buildValidInput({ dwellMinutes: -1 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid prompt canary gate inputs");

    expect(() =>
      evaluatePromptCanaryGate(
        buildValidInput({ hallucinationRate: 1.1 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid prompt canary gate inputs");

    expect(() =>
      evaluatePromptCanaryGate(
        buildValidInput({ maxHallucinationRate: -0.01 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid prompt canary gate inputs");

    expect(() =>
      evaluatePromptCanaryGate(
        buildValidInput({ costPer1kTokensUsd: -0.001 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid prompt canary gate inputs");

    expect(() =>
      evaluatePromptCanaryGate(
        buildValidInput({ maxCostPer1kTokensUsd: 0 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid prompt canary gate inputs");
  });
});
